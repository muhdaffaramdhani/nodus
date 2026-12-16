import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_MANUAL_NODES_PER_MAP,
  createNodeRequestSchema,
  nodeSchema,
  updateNodeRequestSchema,
} from '@nodus/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { mergeDrafts, nodes, questions, quizzes } from '../db/schema.js';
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

describe('node-editor schemas', () => {
  it('validates create/update schemas and nullable source fields on nodeSchema', () => {
    expect(
      createNodeRequestSchema.safeParse({
        parent_id: 'root-1',
        label: 'Konsep Manual Baru',
      }).success,
    ).toBe(true);

    expect(
      updateNodeRequestSchema.safeParse({
        label: 'Label Baru',
      }).success,
    ).toBe(true);

    expect(updateNodeRequestSchema.safeParse({}).success).toBe(false);

    expect(
      nodeSchema.safeParse({
        id: 'n1',
        user_id: 'local',
        session_id: 's1',
        parent_id: 'root',
        label: 'Manual',
        detail: '',
        level: 1,
        source_doc_id: null,
        source_page: null,
        edited_by_user: true,
        pos_x: 0,
        pos_y: 0,
      }).success,
    ).toBe(true);

    expect(
      nodeSchema.safeParse({
        id: 'n1',
        user_id: 'local',
        session_id: 's1',
        parent_id: 'root',
        label: 'Invalid',
        detail: '',
        level: 1,
        source_doc_id: 'doc-1',
        source_page: null,
        edited_by_user: true,
        pos_x: 0,
        pos_y: 0,
      }).success,
    ).toBe(false);
  });
});

describe('node-editor endpoints & D-005 manual node safety', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;
  let storage: LocalStorageProvider;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-editor-'));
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

  it('menegakkan CHECK constraint sumber di DB, isolasi user, edit/hapus subtree, dan mempertahankan simpul manual saat dokumen dihapus', async () => {
    await createSession('user-1', dbCtx.db, { id: 'sess-e1', title: 'Sesi Editor' });
    await storage.put('sess-e1/doc1.txt', new TextEncoder().encode('Isi dokumen'));
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-e1',
      session_id: 'sess-e1',
      file_name: 'doc1.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: 1,
      storage_path: 'sess-e1/doc1.txt',
    });

    await createNode('user-1', dbCtx.db, {
      id: 'e-root',
      session_id: 'sess-e1',
      parent_id: null,
      label: 'Akar Editor',
      detail: 'Akar',
      level: 0,
      source_doc_id: 'doc-e1',
      source_page: 1,
    });

    // CHECK constraint menolak pasangan sumber tidak lengkap
    await expect(
      dbCtx.db.insert(nodes).values({
        id: 'bad-src',
        user_id: 'user-1',
        session_id: 'sess-e1',
        parent_id: 'e-root',
        label: 'Invalid',
        detail: '',
        level: 1,
        source_doc_id: 'doc-e1',
        source_page: null,
      }),
    ).rejects.toThrow();

    const app = makeApp();

    // User B tidak bisa membuat/mengubah/menghapus simpul milik User A
    const otherCreate = await app.request('/api/sessions/sess-e1/nodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-2' },
      body: JSON.stringify({ parent_id: 'e-root', label: 'Ilegal' }),
    });
    expect(otherCreate.status).toBe(404);

    // Tambah simpul manual -> level = 1, source_doc_id = null, edited_by_user = true
    const createRes = await app.request('/api/sessions/sess-e1/nodes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({
        parent_id: 'e-root',
        label: 'Konsep Manual',
        detail: 'Dibuat sendiri.',
      }),
    });
    expect(createRes.status).toBe(201);
    const createdBody = (await createRes.json()) as {
      node: {
        id: string;
        level: number;
        source_doc_id: string | null;
        source_page: number | null;
        edited_by_user: boolean;
      };
    };
    expect(createdBody.node.level).toBe(1);
    expect(createdBody.node.source_doc_id).toBeNull();
    expect(createdBody.node.source_page).toBeNull();
    expect(createdBody.node.edited_by_user).toBe(true);

    // Tambah cabang dari doc-e1 yang akan dihapus lewat editor
    await createNode('user-1', dbCtx.db, {
      id: 'e-branch',
      session_id: 'sess-e1',
      parent_id: 'e-root',
      label: 'Cabang Dihapus',
      detail: 'Detail cabang',
      level: 1,
      source_doc_id: 'doc-e1',
      source_page: 1,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'e-child-edited',
      session_id: 'sess-e1',
      parent_id: 'e-branch',
      label: 'Anak Diedit',
      detail: 'Detail anak',
      level: 2,
      source_doc_id: 'doc-e1',
      source_page: 1,
    });

    // User B tidak bisa mengubah e-child-edited
    const otherPatch = await app.request('/api/nodes/e-child-edited', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-2' },
      body: JSON.stringify({ label: 'Bajakan' }),
    });
    expect(otherPatch.status).toBe(404);

    // Edit e-child-edited -> otomatis edited_by_user=true
    const patchRes = await app.request('/api/nodes/e-child-edited', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ label: 'Anak Hasil Edit', detail: 'Detail baru' }),
    });
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as {
      node: { edited_by_user: boolean; label: string };
    };
    expect(patchBody.node.edited_by_user).toBe(true);
    expect(patchBody.node.label).toBe('Anak Hasil Edit');

    // Root tidak bisa dihapus
    const rootPrev = await app.request('/api/nodes/e-root/delete-preview', {
      headers: { 'x-test-user': 'user-1' },
    });
    expect(rootPrev.status).toBe(400);
    const rootDel = await app.request('/api/nodes/e-root', {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(rootDel.status).toBe(400);

    // Tambah link, soal kuis, dan draf merge pada e-branch untuk menguji pembersihan subtree
    await createLink('user-1', dbCtx.db, {
      id: 'e-lnk',
      session_id: 'sess-e1',
      from_node: 'e-branch',
      to_node: createdBody.node.id,
      label: 'terkait',
    });
    await dbCtx.db.insert(questions).values({
      id: 'e-q1',
      user_id: 'user-1',
      session_id: 'sess-e1',
      node_id: 'e-child-edited',
      type: 'tf',
      question: 'Soal?',
      options: null,
      answer_key: 'Benar',
      explanation: 'Penjelasan.',
      difficulty: 'easy',
    });
    await dbCtx.db.insert(quizzes).values({
      id: 'e-quiz1',
      user_id: 'user-1',
      session_id: 'sess-e1',
      question_ids: ['e-q1'],
      requested_count: 1,
    });
    await dbCtx.db.insert(mergeDrafts).values({
      id: 'e-draft1',
      user_id: 'user-1',
      session_id: 'sess-e1',
      document_id: 'doc-e1',
      operations_json: [
        { type: 'extend_detail', node_id: 'e-branch', additional_detail: 'Tambahan' },
      ],
      status: 'pending',
    });

    // Preview hapus e-branch -> 1 keturunan, 1 di antaranya edited_by_user
    const prevRes = await app.request('/api/nodes/e-branch/delete-preview', {
      headers: { 'x-test-user': 'user-1' },
    });
    expect(prevRes.status).toBe(200);
    const prevBody = (await prevRes.json()) as {
      descendant_count: number;
      edited_descendant_count: number;
    };
    expect(prevBody.descendant_count).toBe(1);
    expect(prevBody.edited_descendant_count).toBe(1);

    // Hapus e-branch (klik ganda aman: pertama 200, kedua 404)
    const del1 = await app.request('/api/nodes/e-branch', {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(del1.status).toBe(200);
    const del2 = await app.request('/api/nodes/e-branch', {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(del2.status).toBe(404);

    // Verifikasi tidak ada link, soal, kuis kosong, atau draf pending yatim
    expect(await listLinksBySession('user-1', dbCtx.db, 'sess-e1')).toHaveLength(0);
    expect(await listQuestionsBySession('user-1', dbCtx.db, 'sess-e1')).toHaveLength(0);
    expect(
      await dbCtx.db.select().from(quizzes).where(eq(quizzes.session_id, 'sess-e1')),
    ).toHaveLength(0);
    expect(await listPendingMergeDraftsBySession('user-1', dbCtx.db, 'sess-e1')).toHaveLength(0);

    // Tes DB nyata: hapus doc-e1 TIDAK menghapus simpul manual (Konsep Manual)
    const delDocRes = await app.request('/api/documents/doc-e1', {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(delDocRes.status).toBe(200);

    const remainingNodes = await listNodesBySession('user-1', dbCtx.db, 'sess-e1');
    expect(remainingNodes.some((n) => n.id === createdBody.node.id)).toBe(true);
  });

  it('menegakkan batas maksimal 200 simpul per peta untuk penambahan manual secara transaksional', async () => {
    await createSession('user-1', dbCtx.db, { id: 'sess-limit', title: 'Sesi Batas' });
    await createNode('user-1', dbCtx.db, {
      id: 'lim-root',
      session_id: 'sess-limit',
      parent_id: null,
      label: 'Akar',
      detail: 'Akar',
      level: 0,
      source_doc_id: null,
      source_page: null,
      edited_by_user: true,
    });

    // Isi hingga 199 simpul (1 root + 198 anak)
    const bulk = Array.from({ length: MAX_MANUAL_NODES_PER_MAP - 2 }, (_, idx) => ({
      id: `lim-${idx}`,
      user_id: 'user-1',
      session_id: 'sess-limit',
      parent_id: 'lim-root',
      label: `Simpul ${idx}`,
      detail: '',
      level: 1,
      source_doc_id: null,
      source_page: null,
      edited_by_user: true,
    }));
    await dbCtx.db.insert(nodes).values(bulk);

    const app = makeApp();
    // Dua penambahan bersamaan pada 199 simpul -> hanya 1 yang boleh lolos (200), satunya 400
    const [r1, r2] = await Promise.all([
      app.request('/api/sessions/sess-limit/nodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
        body: JSON.stringify({ parent_id: 'lim-root', label: 'Simpul Ke-200 A' }),
      }),
      app.request('/api/sessions/sess-limit/nodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
        body: JSON.stringify({ parent_id: 'lim-root', label: 'Simpul Ke-200 B' }),
      }),
    ]);

    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 400]);

    const failedRes = r1.status === 400 ? r1 : r2;
    const failedBody = (await failedRes.json()) as { error: string };
    expect(failedBody.error).toContain('200');

    const finalNodes = await listNodesBySession('user-1', dbCtx.db, 'sess-limit');
    expect(finalNodes).toHaveLength(MAX_MANUAL_NODES_PER_MAP);
  });

  it('memindahkan posisi simpul, reset layout, serta menambah/menghapus link dengan isolasi user dan anti-duplikat konkuren', async () => {
    await createSession('user-1', dbCtx.db, { id: 'sess-drag', title: 'Sesi Drag & Link' });
    await createNode('user-1', dbCtx.db, {
      id: 'd-root',
      session_id: 'sess-drag',
      parent_id: null,
      label: 'Akar',
      detail: 'Akar',
      level: 0,
      source_doc_id: null,
      source_page: null,
      edited_by_user: false,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'd-a',
      session_id: 'sess-drag',
      parent_id: 'd-root',
      label: 'Cabang A',
      detail: 'A',
      level: 1,
      source_doc_id: null,
      source_page: null,
      edited_by_user: false,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'd-b',
      session_id: 'sess-drag',
      parent_id: 'd-root',
      label: 'Cabang B',
      detail: 'B',
      level: 1,
      source_doc_id: null,
      source_page: null,
      edited_by_user: false,
    });

    const app = makeApp();

    // User B tidak bisa mengubah posisi atau membuat link di sesi User A
    const otherMove = await app.request('/api/nodes/d-a/position', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-2' },
      body: JSON.stringify({ pos_x: 100, pos_y: 200 }),
    });
    expect(otherMove.status).toBe(404);

    // Posisi tidak valid (out of range / NaN) ditolak 400
    const badMove = await app.request('/api/nodes/d-a/position', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ pos_x: 999999, pos_y: 10 }),
    });
    expect(badMove.status).toBe(400);

    // Simpan posisi valid -> parent_id dan edited_by_user tidak berubah
    const okMove = await app.request('/api/nodes/d-a/position', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ pos_x: 420, pos_y: 180 }),
    });
    expect(okMove.status).toBe(200);
    const movedBody = (await okMove.json()) as {
      node: { pos_x: number; pos_y: number; parent_id: string | null; edited_by_user: boolean };
    };
    expect(movedBody.node.pos_x).toBe(420);
    expect(movedBody.node.pos_y).toBe(180);
    expect(movedBody.node.parent_id).toBe('d-root');
    expect(movedBody.node.edited_by_user).toBe(false);

    // Reset layout mengembalikan pos_x=0, pos_y=0
    const resetRes = await app.request('/api/sessions/sess-drag/reset-layout', {
      method: 'POST',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(resetRes.status).toBe(200);
    const nodesAfterReset = await listNodesBySession('user-1', dbCtx.db, 'sess-drag');
    expect(nodesAfterReset.every((n) => n.pos_x === 0 && n.pos_y === 0)).toBe(true);

    // Self-link & duplikat induk-anak ditolak 400
    const selfLink = await app.request('/api/sessions/sess-drag/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ from_node: 'd-a', to_node: 'd-a', label: 'diri' }),
    });
    expect(selfLink.status).toBe(400);

    const parentChildLink = await app.request('/api/sessions/sess-drag/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ from_node: 'd-root', to_node: 'd-a', label: 'induk' }),
    });
    expect(parentChildLink.status).toBe(400);

    // Dua request bersamaan untuk link A->B -> satu 201, satu 409
    const [l1, l2] = await Promise.all([
      app.request('/api/sessions/sess-drag/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
        body: JSON.stringify({ from_node: 'd-a', to_node: 'd-b', label: 'mendukung' }),
      }),
      app.request('/api/sessions/sess-drag/links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
        body: JSON.stringify({ from_node: 'd-a', to_node: 'd-b', label: 'mendukung' }),
      }),
    ]);
    expect([l1.status, l2.status].sort((a, b) => a - b)).toEqual([201, 409]);
    const createdLinkRes = l1.status === 201 ? l1 : l2;
    const createdLinkBody = (await createdLinkRes.json()) as { link: { id: string } };

    // Arah sebaliknya B->A diizinkan sebagai relasi berarah berbeda
    const revLink = await app.request('/api/sessions/sess-drag/links', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ from_node: 'd-b', to_node: 'd-a', label: 'didukung oleh' }),
    });
    expect(revLink.status).toBe(201);

    // User B tidak bisa menghapus link User A
    const otherDelLink = await app.request(`/api/links/${createdLinkBody.link.id}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherDelLink.status).toBe(404);

    // Hapus link oleh User A -> 200, kedua -> 404
    const delLink1 = await app.request(`/api/links/${createdLinkBody.link.id}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(delLink1.status).toBe(200);
    const delLink2 = await app.request(`/api/links/${createdLinkBody.link.id}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(delLink2.status).toBe(404);
  });
});
