import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  HostedQuotaPolicy,
  LocalQuotaPolicy,
  LocalStorageProvider,
  type AuthProvider,
} from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { allowlist, usageLog } from '../db/schema.js';
import { getQuotaDayBounds } from '../lib/quota-timezone.js';
import { LlmService } from '../llm/client.js';
import type { LlmCompletionRequest, LlmProvider } from '../llm/types.js';
import {
  createDocument,
  createNode,
  createSession,
  updateDocumentStatus,
} from '../repositories/index.js';
import { processDocument } from '../services/process-document.js';

describe('HostedQuotaPolicy, timezone reset, concurrency, & retry limit (Task 6.4)', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-quota-'));
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeApp(nowRef: { current: Date }, maxRetries = 2) {
    const auth: AuthProvider = {
      async authenticate(req) {
        const userId = req.headers.get('x-test-user') ?? 'quota-u1';
        const email = req.headers.get('x-test-email') ?? 'quota1@example.com';
        return { userId, email, role: 'user' };
      },
    };

    const generateMock = vi.fn(async (_req: LlmCompletionRequest) => ({
      text: JSON.stringify({
        questions: [
          {
            node_id: 'q-node-1',
            type: 'tf',
            question: 'Apakah sel adalah unit dasar kehidupan?',
            options: ['true', 'false'],
            answer_key: 'true',
            explanation: 'Sel adalah unit dasar kehidupan.',
            difficulty: 'easy',
          },
        ],
      }),
      tokens_in: 120,
      tokens_out: 45,
      model: 'mock-model',
    }));

    const provider: LlmProvider = {
      generate: generateMock,
    };

    const quota = new HostedQuotaPolicy({
      db: dbCtx.db,
      timeZone: 'Asia/Jakarta',
      maxDocumentRetriesPerDay: maxRetries,
      nowFn: () => nowRef.current,
    });

    const app = createApp({
      env: localEnv,
      db: dbCtx,
      adapters: {
        auth,
        storage: new LocalStorageProvider(tempDir),
        quota,
      },
      llm: new LlmService(provider, localEnv),
    });

    return { app, generateMock };
  }

  it('menghitung batas awal hari dan reset sesuai zona waktu Asia/Jakarta (UTC+7)', () => {
    // 2026-12-17 16:59:59 UTC = 2026-12-17 23:59:59 WIB
    const beforeMidnightWib = new Date('2026-12-17T16:59:59.000Z');
    const boundsBefore = getQuotaDayBounds(beforeMidnightWib, 'Asia/Jakarta');
    expect(boundsBefore.startOfDay.toISOString()).toBe('2026-12-16T17:00:00.000Z');
    expect(boundsBefore.nextReset.toISOString()).toBe('2026-12-17T17:00:00.000Z');

    // 2026-12-17 17:00:00 UTC = 2026-12-18 00:00:00 WIB (sudah hari baru!)
    const atMidnightWib = new Date('2026-12-17T17:00:00.000Z');
    const boundsAfter = getQuotaDayBounds(atMidnightWib, 'Asia/Jakarta');
    expect(boundsAfter.startOfDay.toISOString()).toBe('2026-12-17T17:00:00.000Z');
    expect(boundsAfter.nextReset.toISOString()).toBe('2026-12-18T17:00:00.000Z');
  });

  it('menolak upload dan generate-quiz (429) saat kuota habis tanpa memanggil LLM, dan mereset di pergantian hari', async () => {
    const nowRef = { current: new Date('2026-12-17T16:50:00.000Z') }; // 23:50 WIB
    const { app, generateMock } = makeApp(nowRef);

    await dbCtx.db
      .insert(allowlist)
      .values({
        email: 'quota1@example.com',
        role: 'user',
        daily_upload_quota: 1,
        daily_quiz_quota: 1,
        active: true,
      })
      .onConflictDoNothing();

    await createSession('quota-u1', dbCtx.db, { id: 'q-sess-1', title: 'Sesi Kuota' });
    await createNode('quota-u1', dbCtx.db, {
      id: 'q-node-1',
      session_id: 'q-sess-1',
      parent_id: null,
      label: 'Sel',
      detail: 'Sel adalah unit dasar makhluk hidup.',
      level: 0,
      source_doc_id: null,
      source_page: null,
    });

    // Upload ke-1 sukses
    const form1 = new FormData();
    form1.append('file', new File(['Materi biologi sel'], 'materi1.txt', { type: 'text/plain' }));
    const up1 = await app.request('/api/sessions/q-sess-1/documents', {
      method: 'POST',
      headers: { 'x-test-user': 'quota-u1', 'x-test-email': 'quota1@example.com' },
      body: form1,
    });
    expect(up1.status).toBe(201);

    // Upload ke-2 pada hari WIB yang sama -> 429
    const form2 = new FormData();
    form2.append('file', new File(['Materi kedua'], 'materi2.txt', { type: 'text/plain' }));
    const up2 = await app.request('/api/sessions/q-sess-1/documents', {
      method: 'POST',
      headers: { 'x-test-user': 'quota-u1', 'x-test-email': 'quota1@example.com' },
      body: form2,
    });
    expect(up2.status).toBe(429);
    const up2Body = (await up2.json()) as { error: string };
    expect(up2Body.error).toContain('Asia/Jakarta');

    // Quiz ke-1 sukses (1 panggilan LLM), Quiz ke-2 ditolak 429 tanpa panggilan LLM tambahan
    const q1 = await app.request('/api/sessions/q-sess-1/generate-quiz', {
      method: 'POST',
      headers: {
        'x-test-user': 'quota-u1',
        'x-test-email': 'quota1@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ scope: 'all', count: 1, types: ['tf'] }),
    });
    expect(q1.status).toBe(201);
    expect(generateMock).toHaveBeenCalledTimes(1);

    const q2 = await app.request('/api/sessions/q-sess-1/generate-quiz', {
      method: 'POST',
      headers: {
        'x-test-user': 'quota-u1',
        'x-test-email': 'quota1@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ scope: 'all', count: 1, types: ['tf'] }),
    });
    expect(q2.status).toBe(429);
    expect(generateMock).toHaveBeenCalledTimes(1);

    // Lewati 00:00 WIB -> kuota kembali reset
    nowRef.current = new Date('2026-12-17T17:01:00.000Z'); // 00:01 WIB keesokan harinya
    const form3 = new FormData();
    form3.append('file', new File(['Materi hari baru'], 'materi3.txt', { type: 'text/plain' }));
    const up3 = await app.request('/api/sessions/q-sess-1/documents', {
      method: 'POST',
      headers: { 'x-test-user': 'quota-u1', 'x-test-email': 'quota1@example.com' },
      body: form3,
    });
    expect(up3.status).toBe(201);
  });

  it('dua upload bersamaan hanya meloloskan sesuai sisa kuota (atomik)', async () => {
    const nowRef = { current: new Date('2026-12-18T03:00:00.000Z') };
    const { app } = makeApp(nowRef);

    await dbCtx.db
      .insert(allowlist)
      .values({
        email: 'conc@example.com',
        role: 'user',
        daily_upload_quota: 1,
        daily_quiz_quota: 1,
        active: true,
      })
      .onConflictDoNothing();

    await createSession('conc-u1', dbCtx.db, { id: 'conc-sess', title: 'Sesi Konkuren' });

    const makeUpload = (name: string) => {
      const form = new FormData();
      form.append('file', new File(['Isi dokumen uji'], name, { type: 'text/plain' }));
      return app.request('/api/sessions/conc-sess/documents', {
        method: 'POST',
        headers: { 'x-test-user': 'conc-u1', 'x-test-email': 'conc@example.com' },
        body: form,
      });
    };

    const [resA, resB] = await Promise.all([makeUpload('a.txt'), makeUpload('b.txt')]);
    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 429]);
  });

  it('retry dokumen failed tidak memakai jatah upload baru, dibatasi per hari, dan mencatat token parsial saat LLM gagal', async () => {
    const nowRef = { current: new Date('2026-12-18T05:00:00.000Z') };
    const { app, generateMock } = makeApp(nowRef, 2);

    await dbCtx.db
      .insert(allowlist)
      .values({
        email: 'retry@example.com',
        role: 'user',
        daily_upload_quota: 0, // Jatah upload 0, tetapi dokumen sudah ada & gagal
        daily_quiz_quota: 1,
        active: true,
      })
      .onConflictDoNothing();

    await createSession('retry-u1', dbCtx.db, { id: 'retry-sess', title: 'Sesi Retry' });
    const storage = new LocalStorageProvider(tempDir);
    const storagePath = await storage.put(
      'retry-u1/doc-retry.txt',
      new TextEncoder().encode('Paragraf satu. Paragraf dua.'),
    );
    await createDocument('retry-u1', dbCtx.db, {
      id: 'doc-retry-1',
      session_id: 'retry-sess',
      file_name: 'retry.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: 1,
      storage_path: storagePath,
      status: 'uploaded',
    });
    await updateDocumentStatus('retry-u1', dbCtx.db, 'doc-retry-1', 'failed', 'Gagal sementara');

    // Retry 1 & 2 diizinkan meski daily_upload_quota = 0 (gagal di mock LLM karena format kuis bukan peta, lalu status kembali failed)
    const r1 = await app.request('/api/sessions/retry-sess/documents/doc-retry-1/process', {
      method: 'POST',
      headers: { 'x-test-user': 'retry-u1', 'x-test-email': 'retry@example.com' },
    });
    expect(r1.status).toBe(422);

    const r2 = await app.request('/api/sessions/retry-sess/documents/doc-retry-1/process', {
      method: 'POST',
      headers: { 'x-test-user': 'retry-u1', 'x-test-email': 'retry@example.com' },
    });
    expect(r2.status).toBe(422);

    const callsBeforeLimit = generateMock.mock.calls.length;

    // Retry ke-3 melebihi MAX_DOCUMENT_RETRIES_PER_DAY=2 -> ditolak 429 tanpa memanggil LLM
    const r3 = await app.request('/api/sessions/retry-sess/documents/doc-retry-1/process', {
      method: 'POST',
      headers: { 'x-test-user': 'retry-u1', 'x-test-email': 'retry@example.com' },
    });
    expect(r3.status).toBe(429);
    expect(generateMock.mock.calls.length).toBe(callsBeforeLimit);

    // Uji pencatatan token parsial saat chunk ke-2 melempar error
    let callIdx = 0;
    const partialLlm = new LlmService(
      {
        async generate() {
          callIdx++;
          if (callIdx === 1) {
            return {
              text: JSON.stringify({
                nodes: [
                  {
                    temp_id: 'n1',
                    parent_temp_id: null,
                    label: 'Konsep Utama',
                    detail: 'Detail konsep utama materi.',
                    source: { page: 1 },
                  },
                  {
                    temp_id: 'n2',
                    parent_temp_id: 'n1',
                    label: 'Sub Konsep',
                    detail: 'Detail sub konsep materi.',
                    source: { page: 1 },
                  },
                ],
                links: [],
              }),
              tokens_in: 333,
              tokens_out: 111,
              model: 'mock-model',
            };
          }
          throw new Error('Upstream timeout pada chunk 2');
        },
      },
      parseEnv({ APP_MODE: 'local', CHUNK_TARGET_CHARS: '500' }),
    );

    const partialPath = await storage.put(
      'partial-u1/partial.txt',
      new TextEncoder().encode(
        'Kalimat pertama yang cukup panjang untuk mengisi chunk satu. '.repeat(12) +
          '\n\n' +
          'Kalimat kedua yang cukup panjang untuk mengisi chunk dua. '.repeat(12),
      ),
    );
    await createSession('partial-u1', dbCtx.db, { id: 'partial-sess', title: 'Sesi Parsial' });
    await createDocument('partial-u1', dbCtx.db, {
      id: 'doc-partial-1',
      session_id: 'partial-sess',
      file_name: 'partial.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: 1,
      storage_path: partialPath,
      status: 'uploaded',
    });

    await expect(
      processDocument({
        userId: 'partial-u1',
        db: dbCtx.db,
        storage,
        llm: partialLlm,
        env: parseEnv({ APP_MODE: 'local', CHUNK_TARGET_CHARS: '500' }),
        documentId: 'doc-partial-1',
      }),
    ).rejects.toThrow('Upstream timeout pada chunk 2');

    const partialLogs = await dbCtx.db
      .select()
      .from(usageLog)
      .where(eq(usageLog.user_id, 'partial-u1'));
    expect(partialLogs.length).toBe(1);
    expect(partialLogs[0]?.tokens_in).toBe(333);
    expect(partialLogs[0]?.tokens_out).toBe(111);

    // Pastikan mode local tetap tanpa batas
    const localQuota = new LocalQuotaPolicy();
    expect(await localQuota.checkAndConsume('local', 'upload')).toEqual({ allowed: true });
    expect(await localQuota.checkDocumentProcessRetry('local', 'doc-1', true)).toEqual({
      allowed: true,
    });
    const localSummary = await localQuota.getDailyQuotaSummary('local');
    expect(localSummary.unlimited).toBe(true);
  });

  it('mengembalikan ringkasan kuota harian untuk hosted user', async () => {
    await dbCtx.db.insert(allowlist).values({
      email: 'ringkas@example.com',
      role: 'user',
      active: true,
      daily_upload_quota: 5,
      daily_quiz_quota: 8,
    });

    const now = new Date('2026-12-22T05:00:00.000Z');
    const policy = new HostedQuotaPolicy({
      db: dbCtx.db,
      timeZone: 'Asia/Jakarta',
      maxDocumentRetriesPerDay: 3,
      nowFn: () => now,
    });

    await policy.checkAndConsume('user-ringkas', 'upload', 'ringkas@example.com');
    await policy.checkAndConsume('user-ringkas', 'quiz', 'ringkas@example.com');
    await policy.checkAndConsume('user-ringkas', 'quiz', 'ringkas@example.com');

    const summary = await policy.getDailyQuotaSummary('user-ringkas', 'ringkas@example.com');
    expect(summary.unlimited).toBe(false);
    expect(summary.timeZone).toBe('Asia/Jakarta');
    expect(summary.upload).toEqual({ used: 1, limit: 5, remaining: 4 });
    expect(summary.quiz).toEqual({ used: 2, limit: 8, remaining: 6 });
  });
});
