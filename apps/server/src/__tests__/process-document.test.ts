import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import type { PdfPageRenderer } from '../extractors/pdf-renderer.js';
import { LlmService, createLlmService, type LlmProvider } from '../llm/index.js';
import { MOCK_MAP_FIXTURE } from '../llm/fixtures/mock-responses.js';
import {
  createDocument,
  createSession,
  getDocumentById,
  listLinksBySession,
  listNodesBySession,
} from '../repositories/index.js';
import { processDocument } from '../services/process-document.js';

describe('process-document pipeline', () => {
  const testEnv = parseEnv({
    APP_MODE: 'local',
    LLM_MODE: 'mock',
    CHUNK_TARGET_CHARS: '500',
    CHARS_PER_PAGE: '200',
  });
  let dbCtx: DatabaseContext;
  let tempDir: string;

  beforeAll(async () => {
    dbCtx = await createDatabase(testEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-proc-'));
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  it('processes multi-chunk TXT sequentially, namespaces temp_id, saves nodes/links, and marks ready', async () => {
    const storage = new LocalStorageProvider(tempDir);
    await createSession('local', dbCtx.db, { id: 'sess-proc-1', title: 'Sesi Proses' });

    const longTxt =
      'Kalimat materi bagian satu tentang basis data relasional dan tabel. '.repeat(12) +
      '\n\n' +
      'Kalimat materi bagian dua tentang indeks B-Tree dan optimasi kueri SQL. '.repeat(12);
    const storagePath = 'sessions/sess-proc-1/doc-txt-1';
    await storage.put(storagePath, new TextEncoder().encode(longTxt));

    await createDocument('local', dbCtx.db, {
      id: 'doc-txt-1',
      session_id: 'sess-proc-1',
      file_name: 'materi.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: null,
      status: 'uploaded',
      storage_path: storagePath,
    });

    const llm = createLlmService(testEnv);
    const progressUpdates: Array<{ completedChunks: number; totalChunks: number }> = [];

    const res = await processDocument({
      userId: 'local',
      db: dbCtx.db,
      storage,
      llm,
      env: testEnv,
      documentId: 'doc-txt-1',
      onProgress: (p) => {
        progressUpdates.push(p);
      },
    });

    expect(res.document.status).toBe('ready');
    expect(progressUpdates.length).toBeGreaterThanOrEqual(2);
    expect(res.nodesCreated).toBe(3 + (progressUpdates.length - 1));
    expect(res.linksCreated).toBe(1);
    expect(progressUpdates.at(-1)?.completedChunks).toBe(progressUpdates.at(-1)?.totalChunks);

    const savedNodes = await listNodesBySession('local', dbCtx.db, 'sess-proc-1');
    const savedLinks = await listLinksBySession('local', dbCtx.db, 'sess-proc-1');
    expect(savedNodes).toHaveLength(res.nodesCreated);
    expect(savedLinks).toHaveLength(1);
    expect(
      savedNodes.every(
        (n) => n.source_page !== null && n.source_page >= 1 && n.source_doc_id === 'doc-txt-1',
      ),
    ).toBe(true);
  });

  it('batches PDF pages with mock renderer and preserves absolute source pages', async () => {
    const storage = new LocalStorageProvider(tempDir);
    await createSession('local', dbCtx.db, { id: 'sess-pdf', title: 'Sesi PDF' });
    const storagePath = 'sessions/sess-pdf/doc-pdf-1';
    await storage.put(storagePath, new TextEncoder().encode('%PDF-1.4\n'));

    await createDocument('local', dbCtx.db, {
      id: 'doc-pdf-1',
      session_id: 'sess-pdf',
      file_name: 'modul.pdf',
      file_type: 'pdf',
      order_no: 1,
      page_count: null,
      status: 'uploaded',
      storage_path: storagePath,
    });

    const mockRenderer: PdfPageRenderer = {
      async renderPages() {
        return {
          pageCount: 10,
          pages: Array.from({ length: 10 }, (_, idx) => ({
            page: idx + 1,
            mimeType: 'image/png' as const,
            dataUrl: 'data:image/png;base64,iVBORw0KGgo=',
          })),
        };
      },
    };

    const progressUpdates: Array<{ completedChunks: number; totalChunks: number }> = [];
    const res = await processDocument({
      userId: 'local',
      db: dbCtx.db,
      storage,
      llm: createLlmService(testEnv),
      env: testEnv,
      documentId: 'doc-pdf-1',
      pdfRenderer: mockRenderer,
      onProgress: (p) => {
        progressUpdates.push(p);
      },
    });

    expect(res.document.status).toBe('ready');
    expect(res.document.page_count).toBe(10);
    // 10 halaman -> 2 batch (8 + 2)
    expect(progressUpdates).toEqual([
      { completedChunks: 1, totalChunks: 2 },
      { completedChunks: 2, totalChunks: 2 },
    ]);
  });

  it('marks document failed and saves no partial nodes when LLM validation fails', async () => {
    const storage = new LocalStorageProvider(tempDir);
    await createSession('local', dbCtx.db, { id: 'sess-fail', title: 'Sesi Gagal' });
    const storagePath = 'sessions/sess-fail/doc-fail-1';
    await storage.put(storagePath, new TextEncoder().encode('Teks singkat materi kuliah.'));

    await createDocument('local', dbCtx.db, {
      id: 'doc-fail-1',
      session_id: 'sess-fail',
      file_name: 'gagal.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: null,
      status: 'uploaded',
      storage_path: storagePath,
    });

    const brokenProvider: LlmProvider = {
      generate: vi.fn(async () => ({
        text: 'not valid json',
        tokens_in: 5,
        tokens_out: 5,
        model: 'broken',
      })),
    };
    const brokenLlm = new LlmService(brokenProvider, testEnv);

    await expect(
      processDocument({
        userId: 'local',
        db: dbCtx.db,
        storage,
        llm: brokenLlm,
        env: testEnv,
        documentId: 'doc-fail-1',
      }),
    ).rejects.toThrow();

    const failedDoc = await getDocumentById('local', dbCtx.db, 'doc-fail-1');
    expect(failedDoc?.status).toBe('failed');
    expect(failedDoc?.error_message).toBeTruthy();
    expect(await listNodesBySession('local', dbCtx.db, 'sess-fail')).toEqual([]);
  });

  it('exposes POST /api/sessions/:sessionId/documents/:documentId/process with user isolation', async () => {
    const storage = new LocalStorageProvider(tempDir);
    const mockAuth: AuthProvider = {
      async authenticate(req) {
        return { userId: req.headers.get('x-test-user') ?? 'user-1', role: 'user' };
      },
    };

    const mockProvider: LlmProvider = {
      async generate() {
        return {
          text: JSON.stringify(MOCK_MAP_FIXTURE),
          tokens_in: 100,
          tokens_out: 150,
          model: 'mock-llm',
        };
      },
    };

    const app = createApp({
      env: testEnv,
      db: dbCtx,
      adapters: {
        auth: mockAuth,
        storage,
        quota: new LocalQuotaPolicy(),
      },
      llm: new LlmService(mockProvider, testEnv),
    });

    await createSession('user-1', dbCtx.db, { id: 'sess-http-1', title: 'Sesi HTTP' });
    await storage.put('sessions/sess-http-1/doc-http-1', new TextEncoder().encode('Materi HTTP.'));
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-http-1',
      session_id: 'sess-http-1',
      file_name: 'http.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: null,
      status: 'uploaded',
      storage_path: 'sessions/sess-http-1/doc-http-1',
    });

    const otherRes = await app.request('/api/sessions/sess-http-1/documents/doc-http-1/process', {
      method: 'POST',
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherRes.status).toBe(404);

    const okRes = await app.request('/api/sessions/sess-http-1/documents/doc-http-1/process', {
      method: 'POST',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(okRes.status).toBe(200);
    const body = (await okRes.json()) as {
      document: { status: string };
      nodes_created: number;
      links_created: number;
    };
    expect(body.document.status).toBe('ready');
    expect(body.nodes_created).toBe(3);
    expect(body.links_created).toBe(1);
  });
});
