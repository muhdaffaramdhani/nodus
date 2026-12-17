import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { documents } from '../db/schema.js';
import { LlmService } from '../llm/client.js';
import type { LlmCompletionRequest, LlmProvider } from '../llm/types.js';
import { createDocument, createSession, listNodesBySession } from '../repositories/index.js';
import { processDocumentStep } from '../services/process-document-step.js';

describe('Serverless async chunk stepping & lease lock (Task 6.6)', () => {
  const localEnv = parseEnv({
    APP_MODE: 'local',
    CHUNK_TARGET_CHARS: '500',
    MAX_LLM_CALLS_PER_DOCUMENT: '10',
    PROCESSING_LOCK_TTL_SECONDS: '60',
  });
  let dbCtx: DatabaseContext;
  let tempDir: string;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-step-'));
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeStepApp(provider: LlmProvider, envOverride = localEnv) {
    const storage = new LocalStorageProvider(tempDir);
    const auth: AuthProvider = {
      async authenticate() {
        return { userId: 'step-u1', email: 'step@example.com', role: 'user' };
      },
    };
    const app = createApp({
      env: envOverride,
      db: dbCtx,
      adapters: {
        auth,
        storage,
        quota: new LocalQuotaPolicy(),
      },
      llm: new LlmService(provider, envOverride),
    });
    return { app, storage };
  }

  const twoChunkText =
    'Bagian pertama menjelaskan struktur sel eukariotik dan fungsi inti sel secara rinci. '.repeat(
      12,
    ) +
    '\n\n' +
    'Bagian kedua menjelaskan respirasi seluler dan produksi ATP pada mitokondria secara rinci. '.repeat(
      12,
    );

  it('menolak panggilan bersamaan pada dokumen sama (lease lock), idempoten saat replay, dan hasil akhir sama dengan sekali jalan', async () => {
    let callCount = 0;
    let releaseFirstCall: (() => void) | null = null;
    const firstCallStarted = new Promise<void>((resolve) => {
      releaseFirstCall = resolve;
    });

    let blockFirst = false;
    const provider: LlmProvider = {
      async generate(req: LlmCompletionRequest) {
        callCount++;
        const isFirst = req.schemaName === 'ai_map';
        if (isFirst && blockFirst) {
          releaseFirstCall?.();
          await new Promise((r) => setTimeout(r, 120));
        }
        return {
          text: isFirst
            ? JSON.stringify({
                nodes: [
                  {
                    temp_id: 'n1',
                    parent_temp_id: null,
                    label: 'Biologi Sel',
                    detail: 'Ilmu tentang sel makhluk hidup.',
                    source: { page: 1 },
                  },
                  {
                    temp_id: 'n2',
                    parent_temp_id: 'n1',
                    label: 'Nukleus',
                    detail: 'Pusat kendali genetik sel.',
                    source: { page: 1 },
                  },
                ],
                links: [],
              })
            : JSON.stringify({
                operations: [
                  {
                    type: 'add_node',
                    temp_id: 'c1',
                    parent_id: 'n1',
                    label: 'Mitokondria',
                    detail: 'Organel penghasil ATP melalui respirasi.',
                    source: { page: 1 },
                  },
                ],
              }),
          tokens_in: 100,
          tokens_out: 50,
          model: 'mock-model',
        };
      },
    };

    const { app, storage } = makeStepApp(provider);
    await createSession('step-u1', dbCtx.db, { id: 'step-sess-1', title: 'Sesi Step' });
    const storagePath = 'sessions/step-sess-1/doc-step-1';
    await storage.put(storagePath, new TextEncoder().encode(twoChunkText));
    await createDocument('step-u1', dbCtx.db, {
      id: 'doc-step-1',
      session_id: 'step-sess-1',
      file_name: 'biologi.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: null,
      status: 'uploaded',
      storage_path: storagePath,
    });

    // Uji konkurensi pada langkah 0: panggil dua kali bersamaan
    blockFirst = true;
    const p1 = app.request('/api/sessions/step-sess-1/documents/doc-step-1/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expected_chunk: 0 }),
    });
    await firstCallStarted;
    const p2 = app.request('/api/sessions/step-sess-1/documents/doc-step-1/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expected_chunk: 0 }),
    });

    const [res1, res2] = await Promise.all([p1, p2]);
    expect([res1.status, res2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    expect(callCount).toBe(1);
    blockFirst = false;

    // Replay idempoten untuk expected_chunk=0 ketika completed_chunks=1 -> 200 tanpa panggil LLM lagi
    const replayRes = await app.request('/api/sessions/step-sess-1/documents/doc-step-1/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expected_chunk: 0 }),
    });
    expect(replayRes.status).toBe(200);
    expect(callCount).toBe(1);
    expect(((await replayRes.json()) as { completed_chunks: number }).completed_chunks).toBe(1);

    // Langkah 1 (chunk 1) -> selesai chunk 2 dari 2
    const step1Res = await app.request('/api/sessions/step-sess-1/documents/doc-step-1/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expected_chunk: 1 }),
    });
    expect(step1Res.status).toBe(200);
    const step1Body = (await step1Res.json()) as {
      done: boolean;
      completed_chunks: number;
      total_chunks: number;
    };
    expect(step1Body.done).toBe(false);
    expect(step1Body.completed_chunks).toBe(2);
    expect(step1Body.total_chunks).toBeGreaterThanOrEqual(2);

    // Jalankan sisa chunk hingga langkah finalisasi -> done=true, status ready, partial_state_json dibersihkan
    let finBody: { done: boolean; nodes_created?: number } = step1Body;
    for (
      let nextChunk = step1Body.completed_chunks;
      nextChunk <= step1Body.total_chunks;
      nextChunk++
    ) {
      const res = await app.request('/api/sessions/step-sess-1/documents/doc-step-1/process', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_chunk: nextChunk }),
      });
      expect(res.status).toBe(200);
      finBody = (await res.json()) as { done: boolean; nodes_created?: number };
    }
    expect(finBody.done).toBe(true);
    expect(finBody.nodes_created).toBe(2 + (step1Body.total_chunks - 1));

    const nodesStep = await listNodesBySession('step-u1', dbCtx.db, 'step-sess-1');
    expect(nodesStep.length).toBe(finBody.nodes_created);
    expect(await storage.get(`${storagePath}.chunks.json`)).toBeNull();

    // Bandingkan dengan pemrosesan sekali jalan (tanpa expected_chunk, mode local)
    await createSession('step-u1', dbCtx.db, { id: 'step-sess-local', title: 'Sesi Local' });
    const localPath = 'sessions/step-sess-local/doc-local-1';
    await storage.put(localPath, new TextEncoder().encode(twoChunkText));
    await createDocument('step-u1', dbCtx.db, {
      id: 'doc-local-1',
      session_id: 'step-sess-local',
      file_name: 'biologi.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: null,
      status: 'uploaded',
      storage_path: localPath,
    });
    const fullRes = await app.request(
      '/api/sessions/step-sess-local/documents/doc-local-1/process',
      {
        method: 'POST',
      },
    );
    expect(fullRes.status).toBe(200);
    const nodesLocal = await listNodesBySession('step-u1', dbCtx.db, 'step-sess-local');
    expect(nodesLocal.map((n) => n.label).sort()).toEqual(nodesStep.map((n) => n.label).sort());
  });

  it('memulihkan lease kedaluwarsa, melanjutkan dari chunk gagal, dan menegakkan batas MAX_LLM_CALLS_PER_DOCUMENT', async () => {
    let failChunk1 = true;
    const generateMock = vi.fn(async (req: LlmCompletionRequest) => {
      if (req.schemaName !== 'ai_map' && failChunk1) {
        throw new Error('Upstream error pada chunk 1');
      }
      return {
        text:
          req.schemaName === 'ai_map'
            ? JSON.stringify({
                nodes: [
                  {
                    temp_id: 'n1',
                    parent_temp_id: null,
                    label: 'Konsep A',
                    detail: 'Detail konsep A.',
                    source: { page: 1 },
                  },
                ],
                links: [],
              })
            : JSON.stringify({
                operations: [
                  {
                    type: 'add_node',
                    temp_id: 'c1',
                    parent_id: 'n1',
                    label: 'Konsep B',
                    detail: 'Detail konsep B.',
                    source: { page: 1 },
                  },
                ],
              }),
        tokens_in: 50,
        tokens_out: 25,
        model: 'mock-model',
      };
    });

    const { app, storage } = makeStepApp({ generate: generateMock });
    await createSession('step-u1', dbCtx.db, { id: 'step-sess-rec', title: 'Sesi Pemulihan' });
    const storagePath = 'sessions/step-sess-rec/doc-rec-1';
    await storage.put(storagePath, new TextEncoder().encode(twoChunkText));
    await createDocument('step-u1', dbCtx.db, {
      id: 'doc-rec-1',
      session_id: 'step-sess-rec',
      file_name: 'materi.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: null,
      status: 'uploaded',
      storage_path: storagePath,
    });

    // Chunk 0 sukses
    const s0 = await app.request('/api/sessions/step-sess-rec/documents/doc-rec-1/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expected_chunk: 0 }),
    });
    expect(s0.status).toBe(200);
    expect(generateMock).toHaveBeenCalledTimes(1);

    // Chunk 1 gagal -> status failed, completed_chunks tetap 1
    const s1Fail = await app.request('/api/sessions/step-sess-rec/documents/doc-rec-1/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expected_chunk: 1 }),
    });
    expect(s1Fail.status).toBe(422);
    const [failedRow] = await dbCtx.db
      .select()
      .from(documents)
      .where(eq(documents.id, 'doc-rec-1'));
    expect(failedRow?.status).toBe('failed');
    expect(failedRow?.completed_chunks).toBe(1);

    // Simulasikan dokumen macet dengan lease kedaluwarsa (processing_lock_until di masa lalu)
    await dbCtx.db
      .update(documents)
      .set({
        status: 'processing',
        processing_lock_until: new Date(Date.now() - 10_000),
      })
      .where(eq(documents.id, 'doc-rec-1'));

    // Perbaiki upstream dan lanjutkan -> melanjutkan dari chunk 1 (tidak mengulang chunk 0!)
    failChunk1 = false;
    const callsBeforeResume = generateMock.mock.calls.length;
    const s1Resume = await app.request('/api/sessions/step-sess-rec/documents/doc-rec-1/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expected_chunk: 1 }),
    });
    expect(s1Resume.status).toBe(200);
    expect(generateMock.mock.calls.length - callsBeforeResume).toBe(1);

    // Uji batas MAX_LLM_CALLS_PER_DOCUMENT=1 langsung pada processDocumentStep
    const tightEnv = parseEnv({
      APP_MODE: 'local',
      CHUNK_TARGET_CHARS: '500',
      MAX_LLM_CALLS_PER_DOCUMENT: '1',
    });
    const storagePath2 = 'sessions/step-sess-rec/doc-limit-1';
    await storage.put(storagePath2, new TextEncoder().encode(twoChunkText));
    await createDocument('step-u1', dbCtx.db, {
      id: 'doc-limit-1',
      session_id: 'step-sess-rec',
      file_name: 'limit.txt',
      file_type: 'txt',
      order_no: 2,
      page_count: null,
      status: 'uploaded',
      storage_path: storagePath2,
    });
    const tightLlm = new LlmService({ generate: generateMock }, tightEnv);
    await processDocumentStep({
      userId: 'step-u1',
      db: dbCtx.db,
      storage,
      llm: tightLlm,
      env: tightEnv,
      sessionId: 'step-sess-rec',
      documentId: 'doc-limit-1',
      expectedChunk: 0,
    });
    await expect(
      processDocumentStep({
        userId: 'step-u1',
        db: dbCtx.db,
        storage,
        llm: tightLlm,
        env: tightEnv,
        sessionId: 'step-sess-rec',
        documentId: 'doc-limit-1',
        expectedChunk: 1,
      }),
    ).rejects.toMatchObject({ status: 429 });
  });
});
