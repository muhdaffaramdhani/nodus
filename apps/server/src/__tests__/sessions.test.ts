import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { createDocument, createLink, createNode } from '../repositories/index.js';

describe('sessions CRUD API', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-sessions-'));
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  it('supports create, list with stats, rename, delete, and cleans up storage files', async () => {
    const storage = new LocalStorageProvider(tempDir);
    const mockAuth: AuthProvider = {
      async authenticate(req) {
        const userId = req.headers.get('x-test-user') ?? 'user-1';
        return { userId, role: 'user' };
      },
    };

    const app = createApp({
      env: localEnv,
      db: dbCtx,
      adapters: {
        auth: mockAuth,
        storage,
        quota: new LocalQuotaPolicy(),
      },
    });

    // 1. Create session
    const createRes = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ title: 'Algoritma Pemrograman' }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { session: { id: string; title: string } };
    expect(created.session.title).toBe('Algoritma Pemrograman');

    // Attach a document + storage file to verify cleanup on delete
    await storage.put('sess-file/doc.txt', new TextEncoder().encode('isi'));
    await createDocument('user-1', dbCtx.db, {
      id: 'doc-1',
      session_id: created.session.id,
      file_name: 'doc.txt',
      file_type: 'txt',
      order_no: 1,
      page_count: 1,
      storage_path: 'sess-file/doc.txt',
    });

    // 2. List sessions with stats
    const listRes = await app.request('/api/sessions', {
      headers: { 'x-test-user': 'user-1' },
    });
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as {
      sessions: Array<{ id: string; document_count: number; node_count: number }>;
    };
    expect(listed.sessions).toHaveLength(1);
    expect(listed.sessions[0]?.document_count).toBe(1);

    // 3. Other user cannot rename or delete
    const otherRename = await app.request(`/api/sessions/${created.session.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-2' },
      body: JSON.stringify({ title: 'Diretas' }),
    });
    expect(otherRename.status).toBe(404);

    const otherDelete = await app.request(`/api/sessions/${created.session.id}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherDelete.status).toBe(404);

    // 3b. Map endpoint returns nodes & links for owner, 404 for other user
    await createNode('user-1', dbCtx.db, {
      id: 'node-root',
      session_id: created.session.id,
      parent_id: null,
      label: 'Struktur Data',
      detail: 'Konsep dasar',
      level: 0,
      source_doc_id: 'doc-1',
      source_page: 1,
    });
    await createNode('user-1', dbCtx.db, {
      id: 'node-child',
      session_id: created.session.id,
      parent_id: 'node-root',
      label: 'Array',
      detail: 'Kumpulan elemen',
      level: 1,
      source_doc_id: 'doc-1',
      source_page: 2,
    });
    await createLink('user-1', dbCtx.db, {
      id: 'link-1',
      session_id: created.session.id,
      from_node: 'node-root',
      to_node: 'node-child',
      label: 'terkait',
    });

    const mapRes = await app.request(`/api/sessions/${created.session.id}/map`, {
      headers: { 'x-test-user': 'user-1' },
    });
    expect(mapRes.status).toBe(200);
    const mapData = (await mapRes.json()) as {
      nodes: Array<{ id: string; label: string }>;
      links: Array<{ id: string; label: string }>;
    };
    expect(mapData.nodes).toHaveLength(2);
    expect(mapData.links).toHaveLength(1);

    const otherMapRes = await app.request(`/api/sessions/${created.session.id}/map`, {
      headers: { 'x-test-user': 'user-2' },
    });
    expect(otherMapRes.status).toBe(404);

    // 4. Owner renames session
    const renameRes = await app.request(`/api/sessions/${created.session.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ title: 'Struktur Data' }),
    });
    expect(renameRes.status).toBe(200);
    const renamed = (await renameRes.json()) as { session: { title: string } };
    expect(renamed.session.title).toBe('Struktur Data');

    // 5. Rejects empty title
    const badCreate = await app.request('/api/sessions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-1' },
      body: JSON.stringify({ title: '   ' }),
    });
    expect(badCreate.status).toBe(400);

    // 6. Owner deletes session -> storage file also deleted
    const deleteRes = await app.request(`/api/sessions/${created.session.id}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-1' },
    });
    expect(deleteRes.status).toBe(200);
    expect(await storage.get('sess-file/doc.txt')).toBeNull();
  });
});
