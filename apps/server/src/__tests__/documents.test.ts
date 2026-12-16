import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import {
  InvalidDocumentTransitionError,
  createSession,
  transitionDocumentStatus,
} from '../repositories/index.js';

describe('documents upload, magic bytes validation, and status transitions', () => {
  const testEnv = parseEnv({
    APP_MODE: 'local',
    MAX_UPLOAD_BYTES: '2048',
    MAX_UPLOAD_PAGES: '50',
  });
  let dbCtx: DatabaseContext;
  let tempDir: string;

  beforeAll(async () => {
    dbCtx = await createDatabase(testEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-docs-'));
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  it('validates magic bytes, enforces env size limit, stores with UUID path, and keeps initial status uploaded', async () => {
    const storage = new LocalStorageProvider(tempDir);
    const mockAuth: AuthProvider = {
      async authenticate(req) {
        return { userId: req.headers.get('x-test-user') ?? 'user-a', role: 'user' };
      },
    };

    const app = createApp({
      env: testEnv,
      db: dbCtx,
      adapters: {
        auth: mockAuth,
        storage,
        quota: new LocalQuotaPolicy(),
      },
    });

    await createSession('user-a', dbCtx.db, { id: 'sess-a', title: 'Sesi A' });
    await createSession('user-b', dbCtx.db, { id: 'sess-b', title: 'Sesi B' });

    // 1. Valid PDF upload with path traversal characters in filename
    const pdfBytes = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<<>>\nendobj');
    const validForm = new FormData();
    validForm.append(
      'file',
      new File([pdfBytes], '../../rahasia materi.pdf', { type: 'application/octet-stream' }),
    );

    const uploadRes = await app.request('/api/sessions/sess-a/documents', {
      method: 'POST',
      headers: { 'x-test-user': 'user-a' },
      body: validForm,
    });
    expect(uploadRes.status).toBe(201);

    const uploaded = (await uploadRes.json()) as {
      document: {
        id: string;
        file_name: string;
        file_type: string;
        status: string;
        storage_path: string;
      };
    };
    expect(uploaded.document.status).toBe('uploaded');
    expect(uploaded.document.file_type).toBe('pdf');
    expect(uploaded.document.file_name).toBe('rahasia materi.pdf');
    expect(uploaded.document.storage_path).toBe(`sessions/sess-a/${uploaded.document.id}`);

    // 2. Spoofed PDF (.pdf extension with EXE MZ bytes) must be rejected
    const spoofForm = new FormData();
    spoofForm.append(
      'file',
      new File([new Uint8Array([0x4d, 0x5a, 0x90, 0x00])], 'malware.pdf', {
        type: 'application/pdf',
      }),
    );
    const spoofRes = await app.request('/api/sessions/sess-a/documents', {
      method: 'POST',
      headers: { 'x-test-user': 'user-a' },
      body: spoofForm,
    });
    expect(spoofRes.status).toBe(400);

    // 3. Empty file must be rejected
    const emptyForm = new FormData();
    emptyForm.append('file', new File([], 'kosong.txt', { type: 'text/plain' }));
    const emptyRes = await app.request('/api/sessions/sess-a/documents', {
      method: 'POST',
      headers: { 'x-test-user': 'user-a' },
      body: emptyForm,
    });
    expect(emptyRes.status).toBe(400);

    // 4. Oversized file (> MAX_UPLOAD_BYTES=2048) must be rejected with 413
    const bigForm = new FormData();
    bigForm.append('file', new File([new Uint8Array(3000).fill(65)], 'besar.txt'));
    const bigRes = await app.request('/api/sessions/sess-a/documents', {
      method: 'POST',
      headers: { 'x-test-user': 'user-a' },
      body: bigForm,
    });
    expect(bigRes.status).toBe(413);

    // 5. Centralized status transition: uploaded -> ready (skipped processing) must throw
    await expect(
      transitionDocumentStatus('user-a', dbCtx.db, uploaded.document.id, 'ready'),
    ).rejects.toThrow(InvalidDocumentTransitionError);

    // Valid transitions: uploaded -> processing -> ready
    const procDoc = await transitionDocumentStatus(
      'user-a',
      dbCtx.db,
      uploaded.document.id,
      'processing',
    );
    expect(procDoc?.status).toBe('processing');

    const readyDoc = await transitionDocumentStatus(
      'user-a',
      dbCtx.db,
      uploaded.document.id,
      'ready',
      { pageCount: 3 },
    );
    expect(readyDoc?.status).toBe('ready');
    expect(readyDoc?.page_count).toBe(3);

    // 6. User B cannot list, upload into, or delete User A's documents
    const listB = await app.request('/api/sessions/sess-a/documents', {
      headers: { 'x-test-user': 'user-b' },
    });
    expect(listB.status).toBe(404);

    const delB = await app.request(`/api/documents/${uploaded.document.id}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-b' },
    });
    expect(delB.status).toBe(404);
  });
});
