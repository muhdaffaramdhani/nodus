import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { deletedSubtrees, nodeSources } from '../db/schema.js';
import { LlmService } from '../llm/client.js';
import {
  createDocument,
  createLink,
  createNode,
  createSession,
  listLinksBySession,
  listNodeSourcesBySession,
  listNodesBySession,
} from '../repositories/index.js';

describe('editor-history undo/redo & idempotency (Task 4.3)', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;
  let storage: LocalStorageProvider;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-history-'));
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

  it('memulihkan subtree utuh (nodes, links, node_sources, edited_by_user), menolak user lain/payload beda/kedaluwarsa, idempoten konkuren, dan redo menghasilkan deletion_id baru', async () => {
    await createSession('user-1', dbCtx.db, { id: 'sess-h1', title: 'Sesi History' });
    await createSession('user-2', dbCtx.db, { id: 'sess-h2', title: 'Sesi User 2' });
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-h1',
      session_id: 'sess-h1',
      file_name: 'h1.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: 1,
      storage_path: 'sess-h1/h1.txt',
    });

    await createNode('user-1', dbCtx.db, {
      id: 'h-root',
      session_id: 'sess-h1',
      parent_id: null,
      label: 'Akar',
      detail: 'Akar',
      level: 0,
      source_doc_id: 'doc-h1',
      source_page: 1,
      edited_by_user: false,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'h-other',
      session_id: 'sess-h1',
      parent_id: 'h-root',
      label: 'Cabang Lain',
      detail: 'Tetap ada',
      level: 1,
      source_doc_id: 'doc-h1',
      source_page: 1,
      edited_by_user: false,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'h-sub',
      session_id: 'sess-h1',
      parent_id: 'h-root',
      label: 'Subtree Hapus',
      detail: 'Detail sub',
      level: 1,
      source_doc_id: 'doc-h1',
      source_page: 1,
      edited_by_user: true,
      pos_x: 150,
      pos_y: 250,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'h-child',
      session_id: 'sess-h1',
      parent_id: 'h-sub',
      label: 'Anak Subtree',
      detail: 'Detail anak',
      level: 2,
      source_doc_id: 'doc-h1',
      source_page: 2,
      edited_by_user: false,
    });
    await dbCtx.db.insert(nodeSources).values({
      id: 'ns-h-sub',
      user_id: 'user-1',
      session_id: 'sess-h1',
      node_id: 'h-sub',
      document_id: 'doc-h1',
      page: 1,
    });
    await createLink('user-1', dbCtx.db, {
      id: 'lnk-h1',
      session_id: 'sess-h1',
      from_node: 'h-sub',
      to_node: 'h-other',
      label: 'terkait',
    });

    const beforeNodes = await listNodesBySession('user-1', dbCtx.db, 'sess-h1');
    const beforeLinks = await listLinksBySession('user-1', dbCtx.db, 'sess-h1');
    const beforeSources = await listNodeSourcesBySession('user-1', dbCtx.db, 'sess-h1');

    const app = makeApp();

    // Hapus h-sub -> dapat deletion_id
    const delOp1 = randomUUID();
    const delRes = await app.request(`/api/nodes/h-sub?op_id=${delOp1}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(delRes.status).toBe(200);
    const delBody = (await delRes.json()) as { deleted_node_ids: string[]; deletion_id: string };
    expect(delBody.deleted_node_ids.sort()).toEqual(['h-child', 'h-sub']);
    expect(delBody.deletion_id).toBeTruthy();

    // User B memakai op_id atau deletion_id milik User A -> ditolak (404)
    const otherRestore = await app.request('/api/sessions/sess-h2/restore-subtree', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-2' },
      body: JSON.stringify({ deletion_id: delBody.deletion_id, op_id: randomUUID() }),
    });
    expect(otherRestore.status).toBe(404);

    // op_id sama dengan payload berbeda -> ditolak 409
    const mismatchDel = await app.request(`/api/nodes/h-other?op_id=${delOp1}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(mismatchDel.status).toBe(409);

    // Dua pemulihan bersamaan dengan deletion_id sama & op_id berbeda -> hanya satu 200, satu 409
    const restoreOpA = randomUUID();
    const restoreOpB = randomUUID();
    const [rA, rB] = await Promise.all([
      app.request('/api/sessions/sess-h1/restore-subtree', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
        body: JSON.stringify({ deletion_id: delBody.deletion_id, op_id: restoreOpA }),
      }),
      app.request('/api/sessions/sess-h1/restore-subtree', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
        body: JSON.stringify({ deletion_id: delBody.deletion_id, op_id: restoreOpB }),
      }),
    ]);
    expect([rA.status, rB.status].sort((a, b) => a - b)).toEqual([200, 409]);

    // Data sesudah restore harus identik dengan sebelum hapus
    const afterNodes = await listNodesBySession('user-1', dbCtx.db, 'sess-h1');
    const afterLinks = await listLinksBySession('user-1', dbCtx.db, 'sess-h1');
    const afterSources = await listNodeSourcesBySession('user-1', dbCtx.db, 'sess-h1');
    expect(afterNodes.sort((a, b) => a.id.localeCompare(b.id))).toEqual(
      beforeNodes.sort((a, b) => a.id.localeCompare(b.id)),
    );
    expect(afterLinks).toEqual(beforeLinks);
    expect(afterSources).toEqual(beforeSources);

    // Redo hapus h-sub -> menghasilkan deletion_id baru
    const redoDel = await app.request(`/api/nodes/h-sub?op_id=${randomUUID()}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(redoDel.status).toBe(200);
    const redoBody = (await redoDel.json()) as { deletion_id: string };
    expect(redoBody.deletion_id).not.toBe(delBody.deletion_id);

    // Snapshot kedaluwarsa ditolak 409
    await dbCtx.db
      .update(deletedSubtrees)
      .set({ expires_at: new Date(Date.now() - 60_000) })
      .where(eq(deletedSubtrees.id, redoBody.deletion_id));
    const expiredRes = await app.request('/api/sessions/sess-h1/restore-subtree', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ deletion_id: redoBody.deletion_id, op_id: randomUUID() }),
    });
    expect(expiredRes.status).toBe(409);

    // Dua request bersamaan create_node dengan op_id sama -> hanya satu efek
    const createOpId = randomUUID();
    const nodeId = randomUUID();
    const [c1, c2] = await Promise.all([
      app.request('/api/sessions/sess-h1/nodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
        body: JSON.stringify({
          id: nodeId,
          op_id: createOpId,
          parent_id: 'h-root',
          label: 'Simpul Idempoten',
          detail: '',
        }),
      }),
      app.request('/api/sessions/sess-h1/nodes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
        body: JSON.stringify({
          id: nodeId,
          op_id: createOpId,
          parent_id: 'h-root',
          label: 'Simpul Idempoten',
          detail: '',
        }),
      }),
    ]);
    expect(c1.status).toBe(201);
    expect(c2.status).toBe(201);

    // PATCH node dapat memulihkan edited_by_user=false saat undo
    const patchUndo = await app.request('/api/nodes/h-other', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ label: 'Cabang Lain', edited_by_user: false }),
    });
    expect(patchUndo.status).toBe(200);
    const patchUndoBody = (await patchUndo.json()) as { node: { edited_by_user: boolean } };
    expect(patchUndoBody.node.edited_by_user).toBe(false);
  });
});
