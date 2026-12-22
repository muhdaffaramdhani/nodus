import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { nodeSources } from '../db/schema.js';
import {
  createDocument,
  createNode,
  createSession,
  getDocumentById,
} from '../repositories/index.js';
import { formatSuggestedTitleFromFileName } from '../services/split-document-session.js';

describe('split document to new session', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-split-'));
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  it('memformat judul sesi saran dari nama file', () => {
    expect(formatSuggestedTitleFromFileName('modul-konsep_v2.docx')).toBe('Modul Konsep V2');
    expect(formatSuggestedTitleFromFileName('catatan-ringkas.txt')).toBe('Catatan Ringkas');
  });

  it('memindahkan dokumen berbeda topik ke sesi baru, mereset status ke uploaded, dan menegakkan isolasi user', async () => {
    const storage = new LocalStorageProvider(tempDir);
    const mockAuth: AuthProvider = {
      async authenticate(req) {
        const userId = req.headers.get('x-test-user') ?? 'user-a';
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

    const oldSessionId = randomUUID();
    await createSession('user-a', dbCtx.db, { id: oldSessionId, title: 'Sesi Awal' });

    const linkedDocId = randomUUID();
    await createDocument('user-a', dbCtx.db, {
      id: linkedDocId,
      session_id: oldSessionId,
      file_name: 'materi-utama.txt',
      file_type: 'txt',
      storage_path: `user-a/${oldSessionId}/${linkedDocId}`,
      status: 'ready',
      page_count: 1,
      order_no: 1,
    });
    const nodeId = randomUUID();
    await createNode('user-a', dbCtx.db, {
      id: nodeId,
      session_id: oldSessionId,
      parent_id: null,
      level: 0,
      label: 'Materi Utama',
      detail: 'Detail',
      source_doc_id: linkedDocId,
      source_page: 1,
      pos_x: 0,
      pos_y: 0,
      edited_by_user: false,
    });
    await dbCtx.db.insert(nodeSources).values({
      id: randomUUID(),
      user_id: 'user-a',
      session_id: oldSessionId,
      node_id: nodeId,
      document_id: linkedDocId,
      page: 1,
    });

    const unrelatedDocId = randomUUID();
    await createDocument('user-a', dbCtx.db, {
      id: unrelatedDocId,
      session_id: oldSessionId,
      file_name: 'modul-konsep.docx',
      file_type: 'docx',
      storage_path: `user-a/${oldSessionId}/${unrelatedDocId}`,
      status: 'ready',
      page_count: 1,
      order_no: 2,
    });

    // User B tidak boleh memindahkan dokumen milik User A
    const forbiddenRes = await app.request(`/api/documents/${unrelatedDocId}/split-to-session`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-test-user': 'user-b',
      },
      body: JSON.stringify({ title: 'Sesi Bajakan' }),
    });
    expect(forbiddenRes.status).toBe(404);

    // Dokumen yang sudah terhubung ke simpul tidak boleh dipindahkan
    const linkedRes = await app.request(`/api/documents/${linkedDocId}/split-to-session`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-test-user': 'user-a',
      },
      body: JSON.stringify({ title: 'Pindah Sesi' }),
    });
    expect(linkedRes.status).toBe(409);

    // Dokumen berbeda topik berhasil dipindahkan ke sesi baru
    const okRes = await app.request(`/api/documents/${unrelatedDocId}/split-to-session`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-test-user': 'user-a',
      },
      body: JSON.stringify({ title: 'Modul Konsep' }),
    });
    expect(okRes.status).toBe(201);
    const body = (await okRes.json()) as {
      session: { id: string; title: string };
      document_id: string;
    };
    expect(body.session.title).toBe('Modul Konsep');
    expect(body.document_id).toBe(unrelatedDocId);

    const movedDoc = await getDocumentById('user-a', dbCtx.db, unrelatedDocId);
    expect(movedDoc?.session_id).toBe(body.session.id);
    expect(movedDoc?.status).toBe('uploaded');
    expect(movedDoc?.completed_chunks).toBe(0);
  });
});
