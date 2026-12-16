import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { usageLog } from '../db/schema.js';
import { LlmService } from '../llm/client.js';
import type { LlmProvider } from '../llm/types.js';
import {
  createDocument,
  createNode,
  createSession,
  getDocumentById,
  listNodesBySession,
  listPendingMergeDraftsBySession,
  updateMergeDraftStatus,
} from '../repositories/index.js';

describe('merge-document service & endpoints', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;
  let storage: LocalStorageProvider;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-merge-'));
    storage = new LocalStorageProvider(tempDir);
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeApp(provider: LlmProvider) {
    const auth: AuthProvider = {
      async authenticate(req) {
        const userId = req.headers.get('x-test-user') ?? 'user-1';
        return { userId, role: 'user' };
      },
    };
    return createApp({
      env: localEnv,
      db: dbCtx,
      adapters: {
        auth,
        storage,
        quota: new LocalQuotaPolicy(),
      },
      llm: new LlmService(provider, localEnv),
    });
  }

  it('menyimpan draf pending dengan sumber per operasi tanpa mengubah peta, idempoten saat bersamaan, dan mengizinkan merge baru setelah applied', async () => {
    await createSession('user-1', dbCtx.db, { id: 'sess-m1', title: 'Jaringan Komputer' });
    await storage.put('sess-m1/doc1.txt', new TextEncoder().encode('Dasar TCP/IP dan OSI.'));
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-m1',
      session_id: 'sess-m1',
      file_name: 'doc1.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: 1,
      storage_path: 'sess-m1/doc1.txt',
    });
    await createNode('user-1', dbCtx.db, {
      id: 'node-m1-root',
      session_id: 'sess-m1',
      parent_id: null,
      label: 'Jaringan Komputer',
      detail: 'Konsep dasar komunikasi data.',
      level: 0,
      source_doc_id: 'doc-m1',
      source_page: 1,
    });

    await storage.put(
      'sess-m1/doc2.txt',
      new TextEncoder().encode('Protokol HTTP bekerja di lapisan aplikasi.'),
    );
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-m2',
      session_id: 'sess-m1',
      file_name: 'doc2.txt',
      file_type: 'txt',
      order_no: 2,
      page_count: 1,
      storage_path: 'sess-m1/doc2.txt',
    });

    const provider: LlmProvider = {
      async generate() {
        return {
          text: JSON.stringify({
            operations: [
              {
                type: 'add_node',
                temp_id: 'm1_1',
                parent_id: 'node-m1-root',
                label: 'Protokol HTTP',
                detail: 'Protokol lapisan aplikasi untuk web.',
                source: { page: 1 },
              },
              {
                type: 'extend_detail',
                node_id: 'node-m1-root',
                additional_detail: 'Mencakup protokol web modern.',
              },
            ],
          }),
          tokens_in: 110,
          tokens_out: 140,
          model: 'mock-merge',
        };
      },
    };

    const app = makeApp(provider);
    const nodesBefore = await listNodesBySession('user-1', dbCtx.db, 'sess-m1');

    // Dua panggilan merge bersamaan -> hanya menghasilkan 1 draf pending
    const [res1, res2] = await Promise.all([
      app.request('/api/documents/doc-m2/merge', {
        method: 'POST',
        headers: { 'x-test-user': 'user-1' },
      }),
      app.request('/api/documents/doc-m2/merge', {
        method: 'POST',
        headers: { 'x-test-user': 'user-1' },
      }),
    ]);

    expect(res1.status).toBe(200);
    expect(res2.status).toBe(200);
    const body1 = (await res1.json()) as {
      draft: {
        id: string;
        status: string;
        operations_json: Array<{ source?: { doc_id?: string } }>;
      };
      operations_count: number;
    };
    const body2 = (await res2.json()) as { draft: { id: string } };

    expect(body1.draft.id).toBe(body2.draft.id);
    expect(body1.draft.status).toBe('pending');
    expect(body1.operations_count).toBe(2);
    expect(body1.draft.operations_json[0]?.source?.doc_id).toBe('doc-m2');
    expect(body1.draft.operations_json[1]?.source?.doc_id).toBe('doc-m2');

    // Peta tidak boleh berubah sebelum apply-merge
    const nodesAfter = await listNodesBySession('user-1', dbCtx.db, 'sess-m1');
    expect(nodesAfter).toHaveLength(nodesBefore.length);

    // usage_log tercatat
    const logs = await dbCtx.db.select().from(usageLog);
    expect(logs.some((l) => l.action === 'merge' && l.tokens_in === 110)).toBe(true);

    // GET merge-drafts terfilter user_id
    const draftsRes = await app.request('/api/sessions/sess-m1/merge-drafts', {
      headers: { 'x-test-user': 'user-1' },
    });
    expect(draftsRes.status).toBe(200);
    const draftsBody = (await draftsRes.json()) as { drafts: Array<{ id: string }> };
    expect(draftsBody.drafts).toHaveLength(1);

    const otherDrafts = await app.request('/api/sessions/sess-m1/merge-drafts', {
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherDrafts.status).toBe(404);

    const otherMerge = await app.request('/api/documents/doc-m2/merge', {
      method: 'POST',
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherMerge.status).toBe(404);

    // Setelah draf lama ditandai applied, merge baru dapat membuat draf baru
    await updateMergeDraftStatus('user-1', dbCtx.db, body1.draft.id, 'applied');
    const res3 = await app.request('/api/documents/doc-m2/merge', {
      method: 'POST',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(res3.status).toBe(200);
    const body3 = (await res3.json()) as { draft: { id: string } };
    expect(body3.draft.id).not.toBe(body1.draft.id);
  });

  it('menangani operasi kosong (ready, draft null) dan JSON rusak (failed)', async () => {
    await storage.put('sess-m1/doc3.txt', new TextEncoder().encode('Ringkasan umum saja.'));
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-m3',
      session_id: 'sess-m1',
      file_name: 'doc3.txt',
      file_type: 'txt',
      order_no: 3,
      page_count: 1,
      storage_path: 'sess-m1/doc3.txt',
    });

    const emptyApp = makeApp({
      async generate() {
        return {
          text: JSON.stringify({ operations: [] }),
          tokens_in: 50,
          tokens_out: 20,
          model: 'mock-merge',
        };
      },
    });

    const emptyRes = await emptyApp.request('/api/documents/doc-m3/merge', {
      method: 'POST',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(emptyRes.status).toBe(200);
    const emptyBody = (await emptyRes.json()) as {
      draft: unknown;
      operations_count: number;
    };
    expect(emptyBody.draft).toBeNull();
    expect(emptyBody.operations_count).toBe(0);
    const doc3 = await getDocumentById('user-1', dbCtx.db, 'doc-m3');
    expect(doc3?.status).toBe('ready');

    // JSON rusak -> status failed
    await storage.put('sess-m1/doc4.txt', new TextEncoder().encode('Materi rusak.'));
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-m4',
      session_id: 'sess-m1',
      file_name: 'doc4.txt',
      file_type: 'txt',
      order_no: 4,
      page_count: 1,
      storage_path: 'sess-m1/doc4.txt',
    });

    const brokenApp = makeApp({
      async generate() {
        return {
          text: '{bukan json',
          tokens_in: 30,
          tokens_out: 10,
          model: 'mock-merge',
        };
      },
    });

    const brokenRes = await brokenApp.request('/api/documents/doc-m4/merge', {
      method: 'POST',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(brokenRes.status).toBe(422);
    const doc4 = await getDocumentById('user-1', dbCtx.db, 'doc-m4');
    expect(doc4?.status).toBe('failed');
  });

  it('jalur /process memilih extract jika dokumen pertama gagal dan memilih merge jika peta sudah ada', async () => {
    await createSession('user-1', dbCtx.db, { id: 'sess-m2', title: 'Sesi Uji Jalur' });
    await storage.put('sess-m2/d1.txt', new TextEncoder().encode('Dokumen 1.'));
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-seq-1',
      session_id: 'sess-m2',
      file_name: 'd1.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: 1,
      storage_path: 'sess-m2/d1.txt',
      status: 'failed',
    });

    await storage.put('sess-m2/d2.txt', new TextEncoder().encode('Dokumen 2 menjadi peta awal.'));
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-seq-2',
      session_id: 'sess-m2',
      file_name: 'd2.txt',
      file_type: 'txt',
      order_no: 2,
      page_count: 1,
      storage_path: 'sess-m2/d2.txt',
    });

    await storage.put('sess-m2/d3.txt', new TextEncoder().encode('Dokumen 3 menjadi draf merge.'));
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-seq-3',
      session_id: 'sess-m2',
      file_name: 'd3.txt',
      file_type: 'txt',
      order_no: 3,
      page_count: 1,
      storage_path: 'sess-m2/d3.txt',
    });

    const smartProvider: LlmProvider = {
      async generate(req) {
        const schemaName = req.jsonSchema?.name ?? req.schemaName;
        if (schemaName === 'ai_merge') {
          const nodes = await listNodesBySession('user-1', dbCtx.db, 'sess-m2');
          return {
            text: JSON.stringify({
              operations: [
                {
                  type: 'add_node',
                  temp_id: 'm1_1',
                  parent_id: nodes[0]!.id,
                  label: 'Konsep Tambahan',
                  detail: 'Dari dokumen 3.',
                  source: { page: 1 },
                },
              ],
            }),
            tokens_in: 40,
            tokens_out: 40,
            model: 'mock',
          };
        }
        return {
          text: JSON.stringify({
            nodes: [
              {
                temp_id: 'n1',
                parent_temp_id: null,
                label: 'Konsep Awal',
                detail: 'Dari dokumen 2.',
                source: { page: 1 },
              },
            ],
            links: [],
          }),
          tokens_in: 40,
          tokens_out: 40,
          model: 'mock',
        };
      },
    };

    const app = makeApp(smartProvider);

    // Jalankan doc 2 dan doc 3 bersamaan -> antrean sesi memastikan doc 2 extract lalu doc 3 merge
    const [p2, p3] = await Promise.all([
      app.request('/api/sessions/sess-m2/documents/doc-seq-2/process', {
        method: 'POST',
        headers: { 'x-test-user': 'user-1' },
      }),
      app.request('/api/sessions/sess-m2/documents/doc-seq-3/process', {
        method: 'POST',
        headers: { 'x-test-user': 'user-1' },
      }),
    ]);

    expect(p2.status).toBe(200);
    expect(p3.status).toBe(200);
    const b2 = (await p2.json()) as { mode: string };
    const b3 = (await p3.json()) as { mode: string };
    expect(b2.mode).toBe('extract');
    expect(b3.mode).toBe('merge');

    const drafts = await listPendingMergeDraftsBySession('user-1', dbCtx.db, 'sess-m2');
    expect(drafts).toHaveLength(1);
  });
});
