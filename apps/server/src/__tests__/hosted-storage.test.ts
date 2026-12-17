import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  LocalQuotaPolicy,
  sanitizeAndEncodeStorageKey,
  StorageProviderError,
  SupabaseStorageProvider,
  type AuthProvider,
} from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { LlmService } from '../llm/client.js';
import { MockLlmProvider } from '../llm/mock-provider.js';
import { createDocument, createSession } from '../repositories/index.js';

const TEST_SUPABASE_URL = 'https://storage-test.supabase.co';
const TEST_SERVICE_KEY = 'mock-service-role-secret-value';

describe('SupabaseStorageProvider & session cleanup (Task 6.5)', () => {
  const localEnv = parseEnv({
    APP_MODE: 'local',
    SUPABASE_SIGNED_URL_EXPIRES_SECONDS: '60',
  });
  let dbCtx: DatabaseContext;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  it('menolak path traversal, backslash, dan karakter kontrol pada storage key', () => {
    expect(() => sanitizeAndEncodeStorageKey('../secret.pdf')).toThrow(StorageProviderError);
    expect(() => sanitizeAndEncodeStorageKey('sessions/../other/doc')).toThrow(
      StorageProviderError,
    );
    expect(() => sanitizeAndEncodeStorageKey('/sessions/s1/doc')).toThrow(StorageProviderError);
    expect(() => sanitizeAndEncodeStorageKey('sessions/s1/doc/')).toThrow(StorageProviderError);
    expect(() => sanitizeAndEncodeStorageKey('sessions\\s1\\doc')).toThrow(StorageProviderError);
    expect(() => sanitizeAndEncodeStorageKey('sessions/s1//doc')).toThrow(StorageProviderError);
    expect(() => sanitizeAndEncodeStorageKey('sessions/s1/doc\x00')).toThrow(StorageProviderError);
    expect(sanitizeAndEncodeStorageKey('sessions/s1/d1')).toBe('sessions/s1/d1');
  });

  it('mendukung put, get, delete, signed URL, dan tidak membocorkan secret pada error atau timeout', async () => {
    const fetchCalls: Array<{ url: string; method: string; headers: Headers }> = [];
    let mode: 'ok' | 'not-found' | 'server-error-with-secret' | 'timeout' = 'ok';

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const headers = new Headers(init?.headers);
      fetchCalls.push({ url, method: init?.method ?? 'GET', headers });

      if (mode === 'timeout') {
        const err = new Error('The operation timed out');
        err.name = 'TimeoutError';
        throw err;
      }

      if (mode === 'not-found') {
        return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
      }

      if (mode === 'server-error-with-secret') {
        return new Response(`Upstream rejected Bearer ${TEST_SERVICE_KEY} header`, { status: 500 });
      }

      if (url.includes('/object/sign/')) {
        return new Response(
          JSON.stringify({ signedURL: '/object/sign/documents/sessions/s1/d1?token=signed-abc' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      if (init?.method === 'GET') {
        return new Response(new Uint8Array([1, 2, 3, 4]), { status: 200 });
      }

      return new Response(JSON.stringify({ Key: 'documents/sessions/s1/d1' }), { status: 200 });
    };

    const storage = new SupabaseStorageProvider({
      supabaseUrl: TEST_SUPABASE_URL,
      serviceRoleKey: TEST_SERVICE_KEY,
      bucket: 'documents',
      signedUrlExpiresSeconds: 60,
      fetchFn: mockFetch,
    });

    await storage.put('sessions/s1/d1', new Uint8Array([1, 2, 3, 4]));
    const downloaded = await storage.get('sessions/s1/d1');
    expect(downloaded).toEqual(new Uint8Array([1, 2, 3, 4]));

    const signedUrl = await storage.getSignedUrl('sessions/s1/d1');
    expect(signedUrl).toBe(
      `${TEST_SUPABASE_URL}/storage/v1/object/sign/documents/sessions/s1/d1?token=signed-abc`,
    );

    await storage.delete('sessions/s1/d1');

    // Pastikan seluruh panggilan hanya menuju origin Supabase yang dikonfigurasi
    for (const call of fetchCalls) {
      expect(new URL(call.url).origin).toBe(TEST_SUPABASE_URL);
      expect(call.headers.get('Authorization')).toBe(`Bearer ${TEST_SERVICE_KEY}`);
      expect(call.headers.get('apikey')).toBe(TEST_SERVICE_KEY);
    }

    // 404 pada get mengembalikan null dan delete bersifat idempoten
    mode = 'not-found';
    expect(await storage.get('sessions/s1/missing')).toBeNull();
    await expect(storage.delete('sessions/s1/missing')).resolves.toBeUndefined();

    // Error 500 dari upstream tidak boleh membocorkan service role key / header Authorization
    mode = 'server-error-with-secret';
    let caughtError: unknown;
    try {
      await storage.put('sessions/s1/d1', new Uint8Array([1]));
    } catch (err) {
      caughtError = err;
    }
    expect(caughtError).toBeInstanceOf(StorageProviderError);
    expect((caughtError as Error).message).not.toContain(TEST_SERVICE_KEY);
    expect((caughtError as Error).message).not.toContain('Bearer');

    // Timeout ditangani sebagai 504 dengan pesan Bahasa Indonesia yang jelas
    mode = 'timeout';
    await expect(storage.get('sessions/s1/d1')).rejects.toMatchObject({
      status: 504,
      message: expect.stringContaining('Waktu tunggu'),
    });
  });

  it('membatasi signed URL hanya untuk pemilik dan menghapus objek storage saat hapus sesi (termasuk sebagian gagal)', async () => {
    const deletedPaths: string[] = [];
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.includes('/object/sign/')) {
        return new Response(
          JSON.stringify({ signedURL: '/object/sign/documents/sessions/s1/d1?token=ok' }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (init?.method === 'DELETE') {
        if (url.includes('doc-fail')) {
          return new Response('Internal error', { status: 500 });
        }
        deletedPaths.push(url);
        return new Response(JSON.stringify({ message: 'Deleted' }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    };

    const storage = new SupabaseStorageProvider({
      supabaseUrl: TEST_SUPABASE_URL,
      serviceRoleKey: TEST_SERVICE_KEY,
      bucket: 'documents',
      signedUrlExpiresSeconds: 60,
      fetchFn: mockFetch,
    });

    const auth: AuthProvider = {
      async authenticate(req) {
        return {
          userId: req.headers.get('x-test-user') ?? 'owner-1',
          role: 'user',
        };
      },
    };

    const app = createApp({
      env: localEnv,
      db: dbCtx,
      adapters: {
        auth,
        storage,
        quota: new LocalQuotaPolicy(),
      },
      llm: new LlmService(new MockLlmProvider(), localEnv),
    });

    await createSession('owner-1', dbCtx.db, { id: 'stor-sess-1', title: 'Sesi Storage' });
    await createDocument('owner-1', dbCtx.db, {
      id: 'doc-ok',
      session_id: 'stor-sess-1',
      file_name: 'a.pdf',
      file_type: 'pdf',
      order_no: 1,
      page_count: 1,
      storage_path: 'sessions/stor-sess-1/doc-ok',
      status: 'uploaded',
    });
    await createDocument('owner-1', dbCtx.db, {
      id: 'doc-fail',
      session_id: 'stor-sess-1',
      file_name: 'b.pdf',
      file_type: 'pdf',
      order_no: 2,
      page_count: 1,
      storage_path: 'sessions/stor-sess-1/doc-fail',
      status: 'uploaded',
    });

    // User lain ditolak 404 saat meminta signed URL
    const otherRes = await app.request('/api/documents/doc-ok/download-url', {
      headers: { 'x-test-user': 'attacker-2' },
    });
    expect(otherRes.status).toBe(404);

    // Pemilik mendapat signed URL berumur pendek (60s)
    const ownerRes = await app.request('/api/documents/doc-ok/download-url', {
      headers: { 'x-test-user': 'owner-1' },
    });
    expect(ownerRes.status).toBe(200);
    expect(await ownerRes.json()).toEqual({
      url: `${TEST_SUPABASE_URL}/storage/v1/object/sign/documents/sessions/s1/d1?token=ok`,
      expires_in: 60,
    });

    // Hapus sesi menghapus semua objek dokumen dan mencatat sebagian yang gagal
    const delRes = await app.request('/api/sessions/stor-sess-1', {
      method: 'DELETE',
      headers: { 'x-test-user': 'owner-1' },
    });
    expect(delRes.status).toBe(200);
    expect(deletedPaths.some((p) => p.includes('doc-ok'))).toBe(true);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    warnSpy.mockRestore();
  });

  it('membatasi ukuran unggah lewat server di mode hosted sesuai HOSTED_MAX_UPLOAD_BYTES', async () => {
    const hostedEnv = parseEnv({
      APP_MODE: 'hosted',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/nodus',
      SUPABASE_URL: TEST_SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY,
      HOSTED_MAX_UPLOAD_BYTES: '2048',
    });

    const storage = new SupabaseStorageProvider({
      supabaseUrl: TEST_SUPABASE_URL,
      serviceRoleKey: TEST_SERVICE_KEY,
      bucket: 'documents',
      fetchFn: async () => new Response('{}', { status: 200 }),
    });

    const auth: AuthProvider = {
      async authenticate() {
        return { userId: 'hosted-u1', role: 'user' };
      },
    };

    const hostedApp = createApp({
      env: hostedEnv,
      db: dbCtx,
      adapters: {
        auth,
        storage,
        quota: new LocalQuotaPolicy(),
      },
      llm: new LlmService(new MockLlmProvider(), hostedEnv),
    });

    await createSession('hosted-u1', dbCtx.db, { id: 'hosted-lim-sess', title: 'Batas Hosted' });

    const limitsRes = await hostedApp.request('/api/sessions/hosted-lim-sess/documents');
    expect(limitsRes.status).toBe(200);
    expect(await limitsRes.json()).toMatchObject({
      limits: { max_upload_bytes: 20 * 1024 * 1024 },
    });

    const form = new FormData();
    form.append('file', new File([new Uint8Array(3000)], 'besar.txt', { type: 'text/plain' }));
    const uploadRes = await hostedApp.request('/api/sessions/hosted-lim-sess/documents', {
      method: 'POST',
      body: form,
    });
    expect(uploadRes.status).toBe(413);
    expect(await uploadRes.json()).toMatchObject({
      error: expect.stringContaining('melebihi batas'),
    });
  });
});
