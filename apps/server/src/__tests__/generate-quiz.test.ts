import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { usageLog } from '../db/schema.js';
import { LlmService } from '../llm/client.js';
import type { LlmCompletionRequest, LlmProvider } from '../llm/types.js';
import {
  createDocument,
  createNode,
  createQuestion,
  createSession,
  listQuestionsBySession,
} from '../repositories/index.js';

describe('generate-quiz endpoint & service', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-quiz-'));
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeTestApp(provider: LlmProvider) {
    const auth: AuthProvider = {
      async authenticate(req) {
        const userId = req.headers.get('x-test-user') ?? 'user-1';
        return { userId, role: 'user' };
      },
    };

    const llm = new LlmService(provider, localEnv);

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

  it('menyembunyikan answer_key/explanation dari respons, menyimpan lengkap ke DB, dan mencatat usage_log', async () => {
    await createSession('user-1', dbCtx.db, { id: 'sess-q1', title: 'Basis Data' });
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-q1',
      session_id: 'sess-q1',
      file_name: 'db.pdf',
      file_type: 'pdf',
      order_no: 1,
      page_count: 5,
      storage_path: 'sess-q1/db.pdf',
    });
    await createNode('user-1', dbCtx.db, {
      id: 'node-r1',
      session_id: 'sess-q1',
      parent_id: null,
      label: 'Basis Data',
      detail: 'Sistem penyimpanan data terstruktur.',
      level: 0,
      source_doc_id: 'doc-q1',
      source_page: 1,
    });

    const provider: LlmProvider = {
      async generate(req: LlmCompletionRequest) {
        expect(req.temperature).toBeGreaterThanOrEqual(0.7);
        expect(req.temperature).toBeLessThanOrEqual(0.9);
        return {
          text: JSON.stringify({
            questions: [
              {
                node_id: 'node-r1',
                type: 'mcq',
                question: 'Apa fungsi utama basis data?',
                options: ['Menyimpan data terstruktur', 'Menghapus file', 'Menggambar', 'Mencetak'],
                answer_key: 'Menyimpan data terstruktur',
                explanation: 'Sesuai materi simpul Basis Data.',
                difficulty: 'easy',
              },
              {
                node_id: 'node-r1',
                type: 'tf',
                question: 'Basis data menyimpan data secara terstruktur.',
                answer_key: 'true',
                explanation: 'Benar menurut materi.',
                difficulty: 'easy',
              },
              {
                // Soal ekstra harus dipotong sesuai count=2
                node_id: 'node-r1',
                type: 'tf',
                question: 'Soal berlebih yang harus dipotong.',
                answer_key: 'false',
                explanation: 'Tidak perlu.',
                difficulty: 'hard',
              },
            ],
          }),
          tokens_in: 150,
          tokens_out: 220,
          model: 'mock-quiz',
        };
      },
    };

    const app = makeTestApp(provider);
    const res = await app.request('/api/sessions/sess-q1/generate-quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ scope: 'all', count: 2 }),
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      requested_count: number;
      generated_count: number;
      questions: Array<Record<string, unknown>>;
    };

    expect(body.requested_count).toBe(2);
    expect(body.generated_count).toBe(2);
    expect(body.questions).toHaveLength(2);
    for (const q of body.questions) {
      expect(q).not.toHaveProperty('answer_key');
      expect(q).not.toHaveProperty('explanation');
    }

    const stored = await listQuestionsBySession('user-1', dbCtx.db, 'sess-q1');
    expect(stored).toHaveLength(2);
    expect(stored[0]?.answer_key).toBeTruthy();
    expect(stored[0]?.explanation).toBeTruthy();

    const logs = await dbCtx.db.select().from(usageLog);
    expect(logs.some((l) => l.action === 'quiz' && l.tokens_in === 150)).toBe(true);

    // User lain ditolak dengan 404
    const otherRes = await app.request('/api/sessions/sess-q1/generate-quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-2' },
      body: JSON.stringify({ scope: 'all', count: 2 }),
    });
    expect(otherRes.status).toBe(404);
  });

  it('melakukan retry per item untuk soal duplikat/out-of-scope dan menolak subtree invalid', async () => {
    await createSession('user-1', dbCtx.db, { id: 'sess-q2', title: 'Algoritma' });
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-q2',
      session_id: 'sess-q2',
      file_name: 'algo.pdf',
      file_type: 'pdf',
      order_no: 1,
      page_count: 5,
      storage_path: 'sess-q2/algo.pdf',
    });
    await createNode('user-1', dbCtx.db, {
      id: 'n-root',
      session_id: 'sess-q2',
      parent_id: null,
      label: 'Algoritma',
      detail: 'Langkah sistematis.',
      level: 0,
      source_doc_id: 'doc-q2',
      source_page: 1,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'n-sub',
      session_id: 'sess-q2',
      parent_id: 'n-root',
      label: 'Sorting',
      detail: 'Mengurutkan elemen.',
      level: 1,
      source_doc_id: 'doc-q2',
      source_page: 2,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'n-other',
      session_id: 'sess-q2',
      parent_id: 'n-root',
      label: 'Searching',
      detail: 'Mencari elemen.',
      level: 1,
      source_doc_id: 'doc-q2',
      source_page: 3,
    });

    await createQuestion('user-1', dbCtx.db, {
      id: 'old-q1',
      session_id: 'sess-q2',
      node_id: 'n-sub',
      type: 'tf',
      question: 'Sorting mengurutkan elemen.',
      options: ['true', 'false'],
      answer_key: 'true',
      explanation: 'Sudah ada.',
      difficulty: 'easy',
    });

    const generateSpy = vi.fn(async (req: LlmCompletionRequest) => {
      const callIdx = generateSpy.mock.calls.length;
      if (callIdx === 1) {
        // Pastikan daftar pertanyaan lama dikirim di prompt
        const userText = String(req.messages[1]?.content ?? '');
        expect(userText).toContain('Sorting mengurutkan elemen.');
        return {
          text: JSON.stringify({
            questions: [
              // Item 1: duplikat dengan soal lama -> ditolak
              {
                node_id: 'n-sub',
                type: 'tf',
                question: 'Sorting mengurutkan elemen!',
                answer_key: 'true',
                explanation: 'Duplikat.',
                difficulty: 'easy',
              },
              // Item 2: node_id di luar subtree n-sub -> ditolak
              {
                node_id: 'n-other',
                type: 'tf',
                question: 'Searching mencari elemen.',
                answer_key: 'true',
                explanation: 'Salah scope.',
                difficulty: 'easy',
              },
              // Item 3: valid
              {
                node_id: 'n-sub',
                type: 'tf',
                question: 'Merge sort termasuk algoritma pengurutan.',
                answer_key: 'true',
                explanation: 'Sesuai materi.',
                difficulty: 'medium',
              },
            ],
          }),
          tokens_in: 100,
          tokens_out: 120,
          model: 'mock-quiz',
        };
      }

      // Retry kedua: hanya diminta 1 soal sisa
      const userText = String(req.messages[1]?.content ?? '');
      expect(userText).toContain('Buat 1 soal baru');
      return {
        text: JSON.stringify({
          questions: [
            {
              node_id: 'n-sub',
              type: 'tf',
              question: 'Quick sort juga digunakan untuk mengurutkan elemen.',
              answer_key: 'true',
              explanation: 'Sesuai materi Sorting.',
              difficulty: 'medium',
            },
          ],
        }),
        tokens_in: 80,
        tokens_out: 90,
        model: 'mock-quiz',
      };
    });

    const app = makeTestApp({ generate: generateSpy });
    const res = await app.request('/api/sessions/sess-q2/generate-quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ scope: 'subtree', root_node_id: 'n-sub', count: 2 }),
    });

    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      requested_count: number;
      generated_count: number;
      questions: Array<{ node_id: string; question: string }>;
    };
    expect(generateSpy).toHaveBeenCalledTimes(2);
    expect(body.generated_count).toBe(2);
    expect(body.questions.every((q) => q.node_id === 'n-sub')).toBe(true);
  });

  it('mengembalikan 502 dan tidak menyimpan kuis jika 0 soal valid setelah retry', async () => {
    const provider: LlmProvider = {
      async generate() {
        return {
          text: JSON.stringify({
            questions: [
              {
                node_id: 'node-tidak-ada',
                type: 'tf',
                question: 'Tidak valid.',
                answer_key: 'true',
                explanation: 'Invalid.',
                difficulty: 'easy',
              },
            ],
          }),
          tokens_in: 50,
          tokens_out: 50,
          model: 'mock-quiz',
        };
      },
    };

    const app = makeTestApp(provider);
    const before = await listQuestionsBySession('user-1', dbCtx.db, 'sess-q1');

    const res = await app.request('/api/sessions/sess-q1/generate-quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ scope: 'all', count: 1 }),
    });

    expect(res.status).toBe(502);
    const after = await listQuestionsBySession('user-1', dbCtx.db, 'sess-q1');
    expect(after).toHaveLength(before.length);
  });

  it('membaca kuis via GET /quizzes/:quizId tanpa membocorkan kunci, mengunci jawaban di POST /check, dan mengisolasi user', async () => {
    const provider: LlmProvider = {
      async generate() {
        return {
          text: JSON.stringify({
            questions: [
              {
                node_id: 'node-r1',
                type: 'tf',
                question: 'Pertanyaan unik untuk pengecekan server.',
                answer_key: 'true',
                explanation: 'Penjelasan resmi dari server.',
                difficulty: 'medium',
              },
            ],
          }),
          tokens_in: 60,
          tokens_out: 70,
          model: 'mock-quiz',
        };
      },
    };

    const app = makeTestApp(provider);
    const genRes = await app.request('/api/sessions/sess-q1/generate-quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ scope: 'all', count: 1 }),
    });
    expect(genRes.status).toBe(201);
    const genBody = (await genRes.json()) as {
      quiz_id: string;
      questions: Array<{ id: string }>;
    };
    expect(genBody.quiz_id).toBeTruthy();

    // GET sebelum dijawab: tidak ada answer_key / explanation
    const getRes = await app.request(`/api/quizzes/${genBody.quiz_id}`, {
      headers: { 'x-test-user': 'user-1' },
    });
    expect(getRes.status).toBe(200);
    const getBody = (await getRes.json()) as {
      questions: Array<Record<string, unknown>>;
      checked_answers: unknown[];
    };
    expect(getBody.questions).toHaveLength(1);
    expect(getBody.questions[0]).not.toHaveProperty('answer_key');
    expect(getBody.questions[0]).not.toHaveProperty('explanation');
    expect(getBody.checked_answers).toHaveLength(0);

    // User lain ditolak 404 pada GET dan POST check
    const otherGet = await app.request(`/api/quizzes/${genBody.quiz_id}`, {
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherGet.status).toBe(404);

    const otherCheck = await app.request(`/api/quizzes/${genBody.quiz_id}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-2' },
      body: JSON.stringify({
        question_id: genBody.questions[0]!.id,
        selected_answer: 'true',
      }),
    });
    expect(otherCheck.status).toBe(404);

    // Jawaban pertama diterima dan mengembalikan kunci + penjelasan
    const checkRes = await app.request(`/api/quizzes/${genBody.quiz_id}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({
        question_id: genBody.questions[0]!.id,
        selected_answer: 'false',
      }),
    });
    expect(checkRes.status).toBe(200);
    const checkBody = (await checkRes.json()) as {
      is_correct: boolean;
      correct_answer: string;
      explanation: string;
    };
    expect(checkBody.is_correct).toBe(false);
    expect(checkBody.correct_answer).toBe('true');
    expect(checkBody.explanation).toBe('Penjelasan resmi dari server.');

    // Jawaban kedua pada soal yang sama ditolak 409
    const secondCheck = await app.request(`/api/quizzes/${genBody.quiz_id}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({
        question_id: genBody.questions[0]!.id,
        selected_answer: 'true',
      }),
    });
    expect(secondCheck.status).toBe(409);
  });

  it('submit-attempt menghitung skor server, idempoten saat bersamaan, menolak check setelah submit, dan mengisolasi user', async () => {
    const provider: LlmProvider = {
      async generate() {
        return {
          text: JSON.stringify({
            questions: [
              {
                node_id: 'node-r1',
                type: 'tf',
                question: 'Soal A untuk submit-attempt.',
                answer_key: 'true',
                explanation: 'Penjelasan A.',
                difficulty: 'easy',
              },
              {
                node_id: 'node-r1',
                type: 'tf',
                question: 'Soal B untuk submit-attempt.',
                answer_key: 'false',
                explanation: 'Penjelasan B.',
                difficulty: 'medium',
              },
              {
                node_id: 'node-r1',
                type: 'tf',
                question: 'Soal C tidak akan dijawab.',
                answer_key: 'true',
                explanation: 'Penjelasan C.',
                difficulty: 'hard',
              },
            ],
          }),
          tokens_in: 80,
          tokens_out: 100,
          model: 'mock-quiz',
        };
      },
    };

    const app = makeTestApp(provider);
    const genRes = await app.request('/api/sessions/sess-q1/generate-quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ scope: 'all', count: 3 }),
    });
    expect(genRes.status).toBe(201);
    const genBody = (await genRes.json()) as {
      quiz_id: string;
      questions: Array<{ id: string }>;
    };

    // 0 jawaban -> 400
    const emptySubmit = await app.request(`/api/quizzes/${genBody.quiz_id}/submit-attempt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ score: 100 }),
    });
    expect(emptySubmit.status).toBe(400);

    // Jawab soal 1 benar ('true'), soal 2 salah ('true', padahal 'false'), soal 3 dibiarkan kosong
    await app.request(`/api/quizzes/${genBody.quiz_id}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ question_id: genBody.questions[0]!.id, selected_answer: 'true' }),
    });
    await app.request(`/api/quizzes/${genBody.quiz_id}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ question_id: genBody.questions[1]!.id, selected_answer: 'true' }),
    });

    // User lain ditolak 404 saat submit
    const otherSubmit = await app.request(`/api/quizzes/${genBody.quiz_id}/submit-attempt`, {
      method: 'POST',
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherSubmit.status).toBe(404);

    // Dua submit bersamaan -> idempoten, menghasilkan attempt_id yang sama
    const [sub1, sub2] = await Promise.all([
      app.request(`/api/quizzes/${genBody.quiz_id}/submit-attempt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
        body: JSON.stringify({ score: 100 }),
      }),
      app.request(`/api/quizzes/${genBody.quiz_id}/submit-attempt`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
        body: JSON.stringify({ score: 100 }),
      }),
    ]);

    expect([200, 201]).toContain(sub1.status);
    expect([200, 201]).toContain(sub2.status);

    const body1 = (await sub1.json()) as {
      attempt_id: string;
      score: number;
      answered_count: number;
      correct_count: number;
      total_count: number;
      wrong_node_ids: string[];
    };
    const body2 = (await sub2.json()) as { attempt_id: string };

    expect(body1.attempt_id).toBe(body2.attempt_id);
    // 1 benar dari 3 total = 33 (mengabaikan score: 100 palsu dari klien)
    expect(body1.score).toBe(33);
    expect(body1.answered_count).toBe(2);
    expect(body1.correct_count).toBe(1);
    expect(body1.total_count).toBe(3);
    expect(body1.wrong_node_ids).toEqual(['node-r1']);

    // Check setelah submit ditolak 409
    const lateCheck = await app.request(`/api/quizzes/${genBody.quiz_id}/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ question_id: genBody.questions[2]!.id, selected_answer: 'true' }),
    });
    expect(lateCheck.status).toBe(409);

    // GET /api/attempts/:attemptId -> mengembalikan rincian termasuk 'unanswered', dan 404 untuk user-2
    const getAttemptRes = await app.request(`/api/attempts/${body1.attempt_id}`, {
      headers: { 'x-test-user': 'user-1' },
    });
    expect(getAttemptRes.status).toBe(200);
    const attemptDetail = (await getAttemptRes.json()) as {
      items: Array<{ status: string }>;
    };
    expect(attemptDetail.items.map((i) => i.status)).toEqual(['correct', 'wrong', 'unanswered']);

    const otherGetAttempt = await app.request(`/api/attempts/${body1.attempt_id}`, {
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherGetAttempt.status).toBe(404);

    // retry-wrong: idempoten saat dipanggil ulang, hanya menyalin soal salah (Soal B), tanpa answer_key/explanation
    const usageBefore = await dbCtx.db.select().from(usageLog);
    const [retry1, retry2] = await Promise.all([
      app.request(`/api/attempts/${body1.attempt_id}/retry-wrong`, {
        method: 'POST',
        headers: { 'x-test-user': 'user-1' },
      }),
      app.request(`/api/attempts/${body1.attempt_id}/retry-wrong`, {
        method: 'POST',
        headers: { 'x-test-user': 'user-1' },
      }),
    ]);

    expect([200, 201]).toContain(retry1.status);
    expect([200, 201]).toContain(retry2.status);
    const retryBody1 = (await retry1.json()) as {
      quiz_id: string;
      generated_count: number;
      questions: Array<Record<string, unknown>>;
    };
    const retryBody2 = (await retry2.json()) as { quiz_id: string };
    expect(retryBody1.quiz_id).toBe(retryBody2.quiz_id);
    expect(retryBody1.generated_count).toBe(1);
    expect(retryBody1.questions[0]?.question).toBe('Soal B untuk submit-attempt.');
    expect(retryBody1.questions[0]).not.toHaveProperty('answer_key');
    expect(retryBody1.questions[0]).not.toHaveProperty('explanation');

    // Tidak menambah usage_log
    const usageAfter = await dbCtx.db.select().from(usageLog);
    expect(usageAfter).toHaveLength(usageBefore.length);

    // User lain ditolak 404 pada retry-wrong
    const otherRetry = await app.request(`/api/attempts/${body1.attempt_id}/retry-wrong`, {
      method: 'POST',
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherRetry.status).toBe(404);
  });

  it('focus_weak_nodes memprioritaskan dan menandai simpul yang sering salah di prompt', async () => {
    await createNode('user-1', dbCtx.db, {
      id: 'node-strong',
      session_id: 'sess-q1',
      parent_id: 'node-r1',
      label: 'Konsep Kuat',
      detail: 'Sudah dikuasai.',
      level: 1,
      source_doc_id: 'doc-q1',
      source_page: 2,
    });

    const spyProvider = vi.fn(async (req: LlmCompletionRequest) => {
      const userPrompt = String(req.messages[1]?.content ?? '');
      const docMatch = userPrompt.match(/<dokumen>\s*([\s\S]*?)\s*<\/dokumen>/);
      const nodesInPrompt = JSON.parse(docMatch?.[1] ?? '[]') as Array<{
        id: string;
        priority?: string;
      }>;
      // node-r1 memiliki jawaban salah pada tes sebelumnya -> harus di urutan pertama & bertanda sering_salah
      expect(nodesInPrompt[0]?.id).toBe('node-r1');
      expect(nodesInPrompt[0]?.priority).toBe('sering_salah');

      return {
        text: JSON.stringify({
          questions: [
            {
              node_id: 'node-r1',
              type: 'tf',
              question: 'Soal fokus simpul lemah yang baru.',
              answer_key: 'true',
              explanation: 'Penjelasan.',
              difficulty: 'medium',
            },
          ],
        }),
        tokens_in: 40,
        tokens_out: 40,
        model: 'mock-quiz',
      };
    });

    const app = makeTestApp({ generate: spyProvider });
    const res = await app.request('/api/sessions/sess-q1/generate-quiz', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ scope: 'all', count: 1, focus_weak_nodes: true }),
    });
    expect(res.status).toBe(201);
  });
});
