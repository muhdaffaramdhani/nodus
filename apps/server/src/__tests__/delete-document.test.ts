import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { documents, mergeDrafts, questions, quizzes } from '../db/schema.js';
import { LlmService } from '../llm/client.js';
import {
  createDocument,
  createLink,
  createNode,
  createSession,
  listLinksBySession,
  listNodesBySession,
  listPendingMergeDraftsBySession,
  listQuestionsBySession,
} from '../repositories/index.js';
import { buildDocumentDeletePlan } from '../services/delete-document-plan.js';

describe('buildDocumentDeletePlan (unit)', () => {
  it('mempertahankan akar jika ada simpul bertahan, mereparent subtree, dan menghitung ulang level', () => {
    const plan = buildDocumentDeletePlan({
      documentId: 'doc-1',
      fileName: 'doc1.pdf',
      nodes: [
        {
          id: 'root',
          parent_id: null,
          label: 'Akar',
          level: 0,
          source_doc_id: 'doc-1',
          source_page: 1,
          edited_by_user: false,
        },
        {
          id: 'n-del',
          parent_id: 'root',
          label: 'Unik Doc 1',
          level: 1,
          source_doc_id: 'doc-1',
          source_page: 1,
          edited_by_user: false,
        },
        {
          id: 'n-child-keep',
          parent_id: 'n-del',
          label: 'Anak Bertahan',
          level: 2,
          source_doc_id: 'doc-2',
          source_page: 1,
          edited_by_user: false,
        },
        {
          id: 'n-grandchild',
          parent_id: 'n-child-keep',
          label: 'Cucu Bertahan',
          level: 3,
          source_doc_id: 'doc-2',
          source_page: 2,
          edited_by_user: false,
        },
      ],
      nodeSources: [
        { node_id: 'root', document_id: 'doc-1', page: 1 },
        { node_id: 'n-del', document_id: 'doc-1', page: 1 },
        { node_id: 'n-child-keep', document_id: 'doc-2', page: 1 },
        { node_id: 'n-grandchild', document_id: 'doc-2', page: 2 },
      ],
      links: [],
      questions: [],
      pendingDrafts: [],
    });

    expect(plan.deleteNodeIds).toEqual(['n-del']);
    expect(plan.preview.nodes_to_retain).toEqual([
      { id: 'root', label: 'Akar', reason: 'retained_as_root' },
    ]);
    expect(plan.preview.nodes_to_reparent).toEqual([
      {
        id: 'n-child-keep',
        label: 'Anak Bertahan',
        new_parent_id: 'root',
        new_parent_label: 'Akar',
      },
    ]);
    expect(plan.hierarchyUpdates).toEqual([
      { id: 'n-child-keep', parent_id: 'root', level: 1 },
      { id: 'n-grandchild', parent_id: 'n-child-keep', level: 2 },
    ]);
  });

  it('menghapus akar juga jika seluruh simpul berasal hanya dari dokumen yang dihapus', () => {
    const plan = buildDocumentDeletePlan({
      documentId: 'doc-1',
      fileName: 'doc1.pdf',
      nodes: [
        {
          id: 'root',
          parent_id: null,
          label: 'Akar',
          level: 0,
          source_doc_id: 'doc-1',
          source_page: 1,
          edited_by_user: false,
        },
        {
          id: 'c1',
          parent_id: 'root',
          label: 'Cabang',
          level: 1,
          source_doc_id: 'doc-1',
          source_page: 1,
          edited_by_user: false,
        },
      ],
      nodeSources: [
        { node_id: 'root', document_id: 'doc-1', page: 1 },
        { node_id: 'c1', document_id: 'doc-1', page: 1 },
      ],
      links: [],
      questions: [],
      pendingDrafts: [],
    });

    expect(plan.deleteNodeIds.sort()).toEqual(['c1', 'root']);
    expect(plan.retainNodeIds).toEqual([]);
  });
});

describe('DELETE /api/documents/:documentId & delete-preview (integration)', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;
  let storage: LocalStorageProvider;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-del-'));
    storage = new LocalStorageProvider(tempDir);
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeApp() {
    const auth: AuthProvider = {
      async authenticate(req) {
        const userId = req.headers.get('x-test-user') ?? 'user-1';
        return { userId, role: 'user' };
      },
    };
    const llm = new LlmService(
      {
        async generate() {
          return { text: '{}', tokens_in: 1, tokens_out: 1, model: 'mock' };
        },
      },
      localEnv,
    );
    return createApp({
      env: localEnv,
      db: dbCtx,
      adapters: {
        auth,
        storage,
        quota: new LocalQuotaPolicy(),
      },
      llm,
    });
  }

  it('menolak akses user lain, menolak dokumen processing, membersihkan simpul/link/kuis/draf sesuai D-005, dan aman diklik ganda', async () => {
    await createSession('user-1', dbCtx.db, { id: 'sess-d1', title: 'Sesi Hapus' });
    await storage.put('sess-d1/d1.txt', new TextEncoder().encode('Doc 1'));
    await storage.put('sess-d1/d2.txt', new TextEncoder().encode('Doc 2'));

    await createDocument('user-1', dbCtx.db, {
      id: 'doc-d1',
      session_id: 'sess-d1',
      file_name: 'doc1.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: 1,
      storage_path: 'sess-d1/d1.txt',
    });
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-d2',
      session_id: 'sess-d1',
      file_name: 'doc2.txt',
      file_type: 'txt',
      order_no: 2,
      page_count: 1,
      storage_path: 'sess-d1/d2.txt',
    });

    // Root berasal dari doc-1, plus multi-source pada n-merged, edited pada n-edited, dan unik pada n-unique
    await createNode('user-1', dbCtx.db, {
      id: 'n-root',
      session_id: 'sess-d1',
      parent_id: null,
      label: 'Akar Peta',
      detail: 'Akar',
      level: 0,
      source_doc_id: 'doc-d1',
      source_page: 1,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'n-unique',
      session_id: 'sess-d1',
      parent_id: 'n-root',
      label: 'Simpul Unik Doc 1',
      detail: 'Akan dihapus',
      level: 1,
      source_doc_id: 'doc-d1',
      source_page: 1,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'n-edited',
      session_id: 'sess-d1',
      parent_id: 'n-unique',
      label: 'Simpul Edit Bertahan',
      detail: 'Diedit user',
      level: 2,
      source_doc_id: 'doc-d1',
      source_page: 1,
      edited_by_user: true,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'n-merged',
      session_id: 'sess-d1',
      parent_id: 'n-root',
      label: 'Simpul Gabungan',
      detail: 'Gabungan',
      level: 1,
      source_doc_id: 'doc-d1',
      source_page: 1,
    });

    // Tambah sumber doc-2 ke n-merged via node_sources
    const { nodeSources } = await import('../db/schema.js');
    await dbCtx.db.insert(nodeSources).values({
      id: 'ns-merged-d2',
      user_id: 'user-1',
      session_id: 'sess-d1',
      node_id: 'n-merged',
      document_id: 'doc-d2',
      page: 2,
    });

    // Link menyentuh simpul terhapus vs antar simpul bertahan
    await createLink('user-1', dbCtx.db, {
      id: 'lnk-del',
      session_id: 'sess-d1',
      from_node: 'n-unique',
      to_node: 'n-merged',
      label: 'hapus',
    });
    await createLink('user-1', dbCtx.db, {
      id: 'lnk-keep',
      session_id: 'sess-d1',
      from_node: 'n-edited',
      to_node: 'n-merged',
      label: 'bertahan',
    });

    // Soal & kuis: 1 kuis campuran (1 soal di n-unique, 1 di n-merged), 1 kuis hanya di n-unique
    await dbCtx.db.insert(questions).values([
      {
        id: 'q-del',
        user_id: 'user-1',
        session_id: 'sess-d1',
        node_id: 'n-unique',
        type: 'tf',
        question: 'Soal hilang?',
        options: null,
        answer_key: 'Benar',
        explanation: 'Penjelasan.',
        difficulty: 'easy',
      },
      {
        id: 'q-keep',
        user_id: 'user-1',
        session_id: 'sess-d1',
        node_id: 'n-merged',
        type: 'tf',
        question: 'Soal bertahan?',
        options: null,
        answer_key: 'Benar',
        explanation: 'Penjelasan.',
        difficulty: 'easy',
      },
    ]);
    await dbCtx.db.insert(quizzes).values([
      {
        id: 'quiz-mixed',
        user_id: 'user-1',
        session_id: 'sess-d1',
        question_ids: ['q-del', 'q-keep'],
        requested_count: 2,
      },
      {
        id: 'quiz-empty',
        user_id: 'user-1',
        session_id: 'sess-d1',
        question_ids: ['q-del'],
        requested_count: 1,
      },
    ]);

    // Draf pending doc-2 yang merujuk simpul terhapus (n-unique)
    await dbCtx.db.insert(mergeDrafts).values({
      id: 'draft-d2',
      user_id: 'user-1',
      session_id: 'sess-d1',
      document_id: 'doc-d2',
      operations_json: [
        {
          type: 'extend_detail',
          node_id: 'n-unique',
          additional_detail: 'Merujuk simpul yang akan terhapus.',
        },
      ],
      status: 'pending',
    });

    const app = makeApp();

    // User B tidak bisa preview atau delete
    const otherPreview = await app.request('/api/documents/doc-d1/delete-preview', {
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherPreview.status).toBe(404);
    const otherDelete = await app.request('/api/documents/doc-d1', {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherDelete.status).toBe(404);

    // Dokumen processing ditolak 409
    await dbCtx.db
      .update(documents)
      .set({ status: 'processing' })
      .where(eq(documents.id, 'doc-d1'));
    const processingDel = await app.request('/api/documents/doc-d1', {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(processingDel.status).toBe(409);

    await dbCtx.db.update(documents).set({ status: 'ready' }).where(eq(documents.id, 'doc-d1'));

    // Preview akurat
    const prevRes = await app.request('/api/documents/doc-d1/delete-preview', {
      headers: { 'x-test-user': 'user-1' },
    });
    expect(prevRes.status).toBe(200);
    const prevBody = (await prevRes.json()) as {
      nodes_to_delete: Array<{ id: string }>;
      nodes_to_retain: Array<{ id: string; reason: string }>;
      nodes_to_reparent: Array<{ id: string; new_parent_id: string }>;
      links_to_delete_count: number;
      questions_to_delete_count: number;
      affected_other_drafts_count: number;
      extend_detail_caveat: boolean;
    };
    expect(prevBody.nodes_to_delete.map((n) => n.id)).toEqual(['n-unique']);
    expect(prevBody.nodes_to_retain.map((n) => n.id).sort()).toEqual([
      'n-edited',
      'n-merged',
      'n-root',
    ]);
    expect(prevBody.nodes_to_reparent).toEqual([
      expect.objectContaining({ id: 'n-edited', new_parent_id: 'n-root' }),
    ]);
    expect(prevBody.links_to_delete_count).toBe(1);
    expect(prevBody.questions_to_delete_count).toBe(1);
    expect(prevBody.affected_other_drafts_count).toBe(1);
    expect(prevBody.extend_detail_caveat).toBe(true);

    // Eksekusi delete (klik ganda -> pertama 200, kedua 404)
    const del1 = await app.request('/api/documents/doc-d1', {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(del1.status).toBe(200);
    const del2 = await app.request('/api/documents/doc-d1', {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(del2.status).toBe(404);

    // Verifikasi hasil di DB
    const nodesAfter = await listNodesBySession('user-1', dbCtx.db, 'sess-d1');
    expect(nodesAfter.filter((n) => n.parent_id === null)).toHaveLength(1);
    expect(nodesAfter.map((n) => n.id).sort()).toEqual(['n-edited', 'n-merged', 'n-root']);

    const editedAfter = nodesAfter.find((n) => n.id === 'n-edited');
    expect(editedAfter?.parent_id).toBe('n-root');
    expect(editedAfter?.level).toBe(1);

    const mergedAfter = nodesAfter.find((n) => n.id === 'n-merged');
    expect(mergedAfter?.source_doc_id).toBe('doc-d2');
    expect(mergedAfter?.source_page).toBe(2);

    const linksAfter = await listLinksBySession('user-1', dbCtx.db, 'sess-d1');
    expect(linksAfter.map((l) => l.id)).toEqual(['lnk-keep']);

    const questionsAfter = await listQuestionsBySession('user-1', dbCtx.db, 'sess-d1');
    expect(questionsAfter.map((q) => q.id)).toEqual(['q-keep']);

    const quizzesAfter = await dbCtx.db
      .select()
      .from(quizzes)
      .where(eq(quizzes.session_id, 'sess-d1'));
    expect(quizzesAfter).toHaveLength(1);
    expect(quizzesAfter[0]?.id).toBe('quiz-mixed');
    expect(quizzesAfter[0]?.question_ids).toEqual(['q-keep']);

    const pendingAfter = await listPendingMergeDraftsBySession('user-1', dbCtx.db, 'sess-d1');
    expect(pendingAfter).toHaveLength(0);

    // File fisik ikut terhapus
    expect(await storage.get('sess-d1/d1.txt')).toBeNull();
    // Pastikan pertanyaan di tabel questions tidak ada yang yatim
    const allQuestions = await dbCtx.db.select().from(questions);
    expect(allQuestions.some((q) => q.node_id === 'n-unique')).toBe(false);
  });

  it('menghapus seluruh peta hingga kosong jika semua simpul berasal dari dokumen tunggal', async () => {
    await createSession('user-1', dbCtx.db, { id: 'sess-empty', title: 'Sesi Kosong' });
    await storage.put('sess-empty/solo.txt', new TextEncoder().encode('Solo'));
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-solo',
      session_id: 'sess-empty',
      file_name: 'solo.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: 1,
      storage_path: 'sess-empty/solo.txt',
    });
    await createNode('user-1', dbCtx.db, {
      id: 'solo-root',
      session_id: 'sess-empty',
      parent_id: null,
      label: 'Root Solo',
      detail: 'Detail',
      level: 0,
      source_doc_id: 'doc-solo',
      source_page: 1,
    });

    const app = makeApp();
    const res = await app.request('/api/documents/doc-solo', {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(res.status).toBe(200);
    const nodesAfter = await listNodesBySession('user-1', dbCtx.db, 'sess-empty');
    expect(nodesAfter).toHaveLength(0);
  });
});
