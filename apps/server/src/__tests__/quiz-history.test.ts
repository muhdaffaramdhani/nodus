import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { SESSION_ATTEMPTS_LIMIT, sessionAttemptsResponseSchema } from '@nodus/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { attempts, quizzes } from '../db/schema.js';
import { LlmService } from '../llm/client.js';
import { MockLlmProvider } from '../llm/mock-provider.js';
import {
  createDocument,
  createNode,
  createQuestion,
  createSession,
  deleteNode,
  deleteQuestion,
} from '../repositories/index.js';

describe('GET /api/sessions/:sessionId/attempts', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-quiz-history-'));
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeTestApp() {
    const auth: AuthProvider = {
      async authenticate(req) {
        const userId = req.headers.get('x-test-user') ?? 'user-a';
        return { userId, role: 'user' };
      },
    };

    const llm = new LlmService(new MockLlmProvider(), localEnv);

    return createApp({
      env: localEnv,
      db: dbCtx,
      adapters: {
        auth,
        storage: new LocalStorageProvider(tempDir),
        quota: new LocalQuotaPolicy(),
      },
      llm,
    });
  }

  it('mengembalikan state kosong untuk sesi tanpa attempt', async () => {
    const app = makeTestApp();
    await createSession('user-a', dbCtx.db, { id: 'hist-empty-sess', title: 'Sesi Kosong' });

    const res = await app.request('/api/sessions/hist-empty-sess/attempts', {
      headers: { 'x-test-user': 'user-a' },
    });

    expect(res.status).toBe(200);
    const body = sessionAttemptsResponseSchema.parse(await res.json());
    expect(body).toEqual({ attempts: [], total_attempts: 0 });
  });

  it('menolak akses riwayat sesi milik user lain (isolasi user_id)', async () => {
    const app = makeTestApp();
    await createSession('user-b', dbCtx.db, { id: 'hist-b-sess', title: 'Sesi User B' });

    const res = await app.request('/api/sessions/hist-b-sess/attempts', {
      headers: { 'x-test-user': 'user-a' },
    });

    expect(res.status).toBe(404);
  });

  it('mengurutkan terbaru di atas, membatasi 20 item, memakai skor tersimpan, dan tetap tampil walau simpul/soal dihapus', async () => {
    const app = makeTestApp();
    const sessionId = 'hist-full-sess';
    await createSession('user-a', dbCtx.db, { id: sessionId, title: 'Sesi Riwayat' });
    await createDocument('user-a', dbCtx.db, {
      id: 'hist-doc-1',
      session_id: sessionId,
      file_name: 'materi.pdf',
      file_type: 'pdf',
      order_no: 1,
      page_count: 1,
      storage_path: 'user-a/hist-doc-1.pdf',
      status: 'ready',
    });
    await createNode('user-a', dbCtx.db, {
      id: 'hist-node-1',
      session_id: sessionId,
      parent_id: null,
      label: 'Konsep 1',
      detail: 'Detail konsep 1',
      level: 0,
      source_doc_id: 'hist-doc-1',
      source_page: 1,
    });
    await createQuestion('user-a', dbCtx.db, {
      id: 'hist-q-1',
      session_id: sessionId,
      node_id: 'hist-node-1',
      type: 'mcq',
      question: 'Pertanyaan 1?',
      options: ['A', 'B', 'C', 'D'],
      answer_key: 'A',
      explanation: 'Penjelasan 1',
      difficulty: 'sedang',
    });

    const totalToInsert = SESSION_ATTEMPTS_LIMIT + 3;
    const baseTime = new Date('2026-01-01T00:00:00.000Z').getTime();

    for (let i = 1; i <= totalToInsert; i++) {
      const quizId = `hist-quiz-${String(i).padStart(2, '0')}`;
      const attemptId = `hist-att-${String(i).padStart(2, '0')}`;
      const createdAt = new Date(baseTime + i * 60_000);

      await dbCtx.db.insert(quizzes).values({
        id: quizId,
        user_id: 'user-a',
        session_id: sessionId,
        question_ids: ['hist-q-1', 'hist-q-2-missing'],
        requested_count: 2,
        answers: [
          {
            question_id: 'hist-q-1',
            node_id: 'hist-node-1',
            selected_answer: 'A',
            is_correct: true,
          },
        ],
        submitted_attempt_id: attemptId,
        created_at: createdAt,
      });

      await dbCtx.db.insert(attempts).values({
        id: attemptId,
        user_id: 'user-a',
        session_id: sessionId,
        quiz_id: quizId,
        // Simpan skor eksplisit untuk memastikan server memakai nilai tersimpan
        score: i === totalToInsert ? 77 : 50,
        answers: [
          {
            question_id: 'hist-q-1',
            node_id: 'hist-node-1',
            selected_answer: 'A',
            is_correct: true,
          },
        ],
        created_at: createdAt,
      });
    }

    // Hapus soal dan simpul untuk memastikan riwayat lama tetap tampil
    await deleteQuestion('user-a', dbCtx.db, 'hist-q-1');
    await deleteNode('user-a', dbCtx.db, 'hist-node-1');

    const res = await app.request(`/api/sessions/${sessionId}/attempts`, {
      headers: { 'x-test-user': 'user-a' },
    });

    expect(res.status).toBe(200);
    const body = sessionAttemptsResponseSchema.parse(await res.json());
    expect(body.total_attempts).toBe(totalToInsert);
    expect(body.attempts).toHaveLength(SESSION_ATTEMPTS_LIMIT);
    expect(body.attempts[0]).toMatchObject({
      attempt_id: `hist-att-${String(totalToInsert).padStart(2, '0')}`,
      quiz_id: `hist-quiz-${String(totalToInsert).padStart(2, '0')}`,
      score: 77,
      answered_count: 1,
      correct_count: 1,
      total_count: 2,
    });
    expect(body.attempts[1]?.attempt_id).toBe(
      `hist-att-${String(totalToInsert - 1).padStart(2, '0')}`,
    );
  });
});
