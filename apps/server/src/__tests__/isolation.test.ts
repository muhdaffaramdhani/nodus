import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HostedNotImplementedError,
  LocalQuotaPolicy,
  LocalStorageProvider,
  UnauthorizedError,
  createAdapters,
  type AuthProvider,
} from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import {
  createAttempt,
  createDocument,
  createLink,
  createNode,
  createQuestion,
  createSession,
  deleteAttempt,
  deleteDocument,
  deleteLink,
  deleteNode,
  deleteQuestion,
  deleteSession,
  getAttemptById,
  getDocumentById,
  getLinkById,
  getNodeById,
  getQuestionById,
  getSessionById,
  listAttemptsBySession,
  listDocumentsBySession,
  listLinksBySession,
  listNodesBySession,
  listQuestionsBySession,
  listSessions,
  renameSession,
  updateDocumentStatus,
  updateLinkLabel,
  updateNode,
  updateQuestionText,
} from '../repositories/index.js';

describe('mode adapters & user_id isolation', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-storage-'));
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  it('provides local auth, disk storage with traversal protection, and unlimited quota', async () => {
    const adapters = createAdapters(localEnv);
    const auth = await adapters.auth.authenticate(new Request('http://localhost/api/me'));
    expect(auth).toEqual({ userId: 'local', role: 'admin' });

    const storage = new LocalStorageProvider(tempDir);
    await storage.put('sess-1/doc.txt', new TextEncoder().encode('halo nodus'));
    const loaded = await storage.get('sess-1/doc.txt');
    expect(new TextDecoder().decode(loaded!)).toBe('halo nodus');

    await storage.delete('sess-1/doc.txt');
    expect(await storage.get('sess-1/doc.txt')).toBeNull();

    await expect(storage.put('../outside.txt', new Uint8Array([1]))).rejects.toThrow();

    const quota = new LocalQuotaPolicy();
    expect(await quota.checkAndConsume('local', 'upload')).toEqual({ allowed: true });
  });

  it('fails closed for hosted stub adapters until Fase 6', async () => {
    const hostedEnv = parseEnv({
      APP_MODE: 'hosted',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/nodus',
    });
    const adapters = createAdapters(hostedEnv);

    await expect(
      adapters.auth.authenticate(new Request('http://localhost/api/me')),
    ).rejects.toThrow(HostedNotImplementedError);
    await expect(adapters.storage.get('k')).rejects.toThrow(HostedNotImplementedError);
    await expect(adapters.quota.checkAndConsume('u1', 'upload')).rejects.toThrow(
      HostedNotImplementedError,
    );
  });

  it('enforces authMiddleware, admin role check, and HTTP session isolation', async () => {
    const mockAuth: AuthProvider = {
      async authenticate(req) {
        const userHeader = req.headers.get('x-test-user');
        if (!userHeader) {
          throw new UnauthorizedError();
        }
        return {
          userId: userHeader,
          role: userHeader === 'admin-user' ? 'admin' : 'user',
        };
      },
    };

    const app = createApp({
      env: localEnv,
      db: dbCtx,
      adapters: {
        auth: mockAuth,
        storage: new LocalStorageProvider(tempDir),
        quota: new LocalQuotaPolicy(),
      },
    });

    await createSession('user-b', dbCtx.db, { id: 'http-sess-b', title: 'Sesi Milik B' });

    const unauthRes = await app.request('/api/me');
    expect(unauthRes.status).toBe(401);

    const userARes = await app.request('/api/sessions/http-sess-b', {
      headers: { 'x-test-user': 'user-a' },
    });
    expect(userARes.status).toBe(404);

    const userBRes = await app.request('/api/sessions/http-sess-b', {
      headers: { 'x-test-user': 'user-b' },
    });
    expect(userBRes.status).toBe(200);

    const forbiddenAdmin = await app.request('/api/admin/ping', {
      headers: { 'x-test-user': 'user-a' },
    });
    expect(forbiddenAdmin.status).toBe(403);

    const okAdmin = await app.request('/api/admin/ping', {
      headers: { 'x-test-user': 'admin-user' },
    });
    expect(okAdmin.status).toBe(200);
  });

  it('prevents user A from reading, modifying, or deleting any resource owned by user B', async () => {
    const userA = 'user-a';
    const userB = 'user-b';

    const sessB = await createSession(userB, dbCtx.db, { id: 'sess-b', title: 'Rahasia B' });
    const docB = await createDocument(userB, dbCtx.db, {
      id: 'doc-b',
      session_id: sessB.id,
      file_name: 'materi-b.pdf',
      file_type: 'pdf',
      order_no: 1,
      page_count: 5,
      storage_path: 'uploads/doc-b.pdf',
    });
    expect(docB).not.toBeNull();

    const nodeB1 = await createNode(userB, dbCtx.db, {
      id: 'node-b1',
      session_id: sessB.id,
      parent_id: null,
      label: 'Akar Materi B',
      detail: 'Detail root B.',
      level: 0,
      source_doc_id: 'doc-b',
      source_page: 1,
    });
    const nodeB2 = await createNode(userB, dbCtx.db, {
      id: 'node-b2',
      session_id: sessB.id,
      parent_id: 'node-b1',
      label: 'Anak Materi B',
      detail: 'Detail anak B.',
      level: 1,
      source_doc_id: 'doc-b',
      source_page: 2,
    });
    expect(nodeB1).not.toBeNull();
    expect(nodeB2).not.toBeNull();

    const linkB = await createLink(userB, dbCtx.db, {
      id: 'link-b',
      session_id: sessB.id,
      from_node: 'node-b1',
      to_node: 'node-b2',
      label: 'terdiri dari',
    });
    expect(linkB).not.toBeNull();

    const questionB = await createQuestion(userB, dbCtx.db, {
      id: 'q-b',
      session_id: sessB.id,
      node_id: 'node-b1',
      type: 'tf',
      question: 'Apakah ini materi B?',
      options: null,
      answer_key: 'true',
      explanation: 'Ya.',
      difficulty: 'easy',
    });
    expect(questionB).not.toBeNull();

    const attemptB = await createAttempt(userB, dbCtx.db, {
      id: 'att-b',
      session_id: sessB.id,
      score: 100,
      answers: [
        {
          question_id: 'q-b',
          node_id: 'node-b1',
          selected_answer: 'true',
          is_correct: true,
        },
      ],
    });
    expect(attemptB).not.toBeNull();

    // User A tidak bisa membaca data user B
    expect(await listSessions(userA, dbCtx.db)).toEqual([]);
    expect(await getSessionById(userA, dbCtx.db, 'sess-b')).toBeNull();
    expect(await listDocumentsBySession(userA, dbCtx.db, 'sess-b')).toEqual([]);
    expect(await getDocumentById(userA, dbCtx.db, 'doc-b')).toBeNull();
    expect(await listNodesBySession(userA, dbCtx.db, 'sess-b')).toEqual([]);
    expect(await getNodeById(userA, dbCtx.db, 'node-b1')).toBeNull();
    expect(await listLinksBySession(userA, dbCtx.db, 'sess-b')).toEqual([]);
    expect(await getLinkById(userA, dbCtx.db, 'link-b')).toBeNull();
    expect(await listQuestionsBySession(userA, dbCtx.db, 'sess-b')).toEqual([]);
    expect(await getQuestionById(userA, dbCtx.db, 'q-b')).toBeNull();
    expect(await listAttemptsBySession(userA, dbCtx.db, 'sess-b')).toEqual([]);
    expect(await getAttemptById(userA, dbCtx.db, 'att-b')).toBeNull();

    // User A tidak bisa menyisipkan resource ke sesi milik user B
    expect(
      await createDocument(userA, dbCtx.db, {
        id: 'doc-hack',
        session_id: 'sess-b',
        file_name: 'hack.txt',
        file_type: 'txt',
        order_no: 2,
        page_count: 1,
        storage_path: 'uploads/hack.txt',
      }),
    ).toBeNull();
    expect(
      await createNode(userA, dbCtx.db, {
        id: 'node-hack',
        session_id: 'sess-b',
        parent_id: null,
        label: 'Hack',
        detail: 'Hack',
        level: 0,
        source_doc_id: 'doc-b',
        source_page: 1,
      }),
    ).toBeNull();
    expect(
      await createLink(userA, dbCtx.db, {
        id: 'link-hack',
        session_id: 'sess-b',
        from_node: 'node-b1',
        to_node: 'node-b2',
        label: 'hack',
      }),
    ).toBeNull();
    expect(
      await createQuestion(userA, dbCtx.db, {
        id: 'q-hack',
        session_id: 'sess-b',
        node_id: 'node-b1',
        type: 'tf',
        question: 'Hack?',
        options: null,
        answer_key: 'false',
        explanation: 'Hack',
        difficulty: 'easy',
      }),
    ).toBeNull();
    expect(
      await createAttempt(userA, dbCtx.db, {
        id: 'att-hack',
        session_id: 'sess-b',
        score: 0,
        answers: [],
      }),
    ).toBeNull();

    // User A tidak bisa mengubah data user B
    expect(await renameSession(userA, dbCtx.db, 'sess-b', 'Diubah A')).toBeNull();
    expect(await updateDocumentStatus(userA, dbCtx.db, 'doc-b', 'failed', 'hack')).toBeNull();
    expect(await updateNode(userA, dbCtx.db, 'node-b1', { label: 'Diubah A' })).toBeNull();
    expect(await updateLinkLabel(userA, dbCtx.db, 'link-b', 'Diubah A')).toBeNull();
    expect(await updateQuestionText(userA, dbCtx.db, 'q-b', 'Diubah A?')).toBeNull();

    // User A tidak bisa menghapus data user B
    expect(await deleteAttempt(userA, dbCtx.db, 'att-b')).toBe(false);
    expect(await deleteQuestion(userA, dbCtx.db, 'q-b')).toBe(false);
    expect(await deleteLink(userA, dbCtx.db, 'link-b')).toBe(false);
    expect(await deleteNode(userA, dbCtx.db, 'node-b2')).toBe(false);
    expect(await deleteDocument(userA, dbCtx.db, 'doc-b')).toBe(false);
    expect(await deleteSession(userA, dbCtx.db, 'sess-b')).toBe(false);

    // Pastikan seluruh data user B tetap utuh
    expect((await getSessionById(userB, dbCtx.db, 'sess-b'))?.title).toBe('Rahasia B');
    expect((await getDocumentById(userB, dbCtx.db, 'doc-b'))?.status).toBe('uploaded');
    expect((await getNodeById(userB, dbCtx.db, 'node-b1'))?.label).toBe('Akar Materi B');
    expect((await getLinkById(userB, dbCtx.db, 'link-b'))?.label).toBe('terdiri dari');
    expect((await getQuestionById(userB, dbCtx.db, 'q-b'))?.question).toBe('Apakah ini materi B?');
    expect((await getAttemptById(userB, dbCtx.db, 'att-b'))?.score).toBe(100);
  });
});
