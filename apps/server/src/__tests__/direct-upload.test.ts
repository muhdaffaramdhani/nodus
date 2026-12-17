import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HostedQuotaPolicy,
  SupabaseStorageProvider,
  type AuthProvider,
} from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { allowlist, documents, pendingUploads, usageLog } from '../db/schema.js';
import { LlmService } from '../llm/client.js';
import { MockLlmProvider } from '../llm/mock-provider.js';
import {
  cleanupExpiredPendingUploads,
  createSession,
  finalizePendingUpload,
} from '../repositories/index.js';

const TEST_SUPABASE_URL = 'https://direct-upload-test.supabase.co';
const TEST_SERVICE_KEY = 'mock-service-role-key-for-test';

describe('Direct upload, pending_uploads, lazy cleanup, & cron (Task 6.5b)', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  function makeStorageMock(
    objects: Map<string, Uint8Array>,
    options: { failDeleteFor?: Set<string> } = {},
  ) {
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method ?? 'GET';

      if (url.includes('/object/upload/sign/')) {
        const keyPart = url.split('/object/upload/sign/documents/')[1] ?? '';
        return new Response(
          JSON.stringify({
            url: `/object/upload/sign/documents/${keyPart}?token=upload-tok`,
            token: 'upload-tok',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }

      const keyPart = decodeURIComponent(url.split('/object/documents/')[1] ?? '');

      if (method === 'DELETE') {
        if (options.failDeleteFor?.has(keyPart)) {
          return new Response('Storage error', { status: 500 });
        }
        if (!objects.has(keyPart)) {
          return new Response('Not found', { status: 404 });
        }
        objects.delete(keyPart);
        return new Response('{}', { status: 200 });
      }

      if (method === 'GET') {
        const bytes = objects.get(keyPart);
        if (!bytes) {
          return new Response('Not found', { status: 404 });
        }
        const rangeHeader = new Headers(init?.headers).get('range');
        if (rangeHeader && rangeHeader.startsWith('bytes=0-')) {
          const end = Number(rangeHeader.replace('bytes=0-', ''));
          const slice = bytes.slice(0, Math.min(bytes.byteLength, end + 1));
          const copy = new Uint8Array(slice.byteLength);
          copy.set(slice);
          return new Response(new Blob([copy]), {
            status: 206,
            headers: {
              'Content-Range': `bytes 0-${Math.max(0, slice.byteLength - 1)}/${bytes.byteLength}`,
            },
          });
        }
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return new Response(new Blob([copy]), { status: 200 });
      }

      return new Response('{}', { status: 200 });
    };

    return new SupabaseStorageProvider({
      supabaseUrl: TEST_SUPABASE_URL,
      serviceRoleKey: TEST_SERVICE_KEY,
      bucket: 'documents',
      fetchFn: mockFetch,
    });
  }

  function makeHostedApp(
    objects: Map<string, Uint8Array>,
    options: {
      cronSecret?: string;
      nowRef?: { current: Date };
      failDeleteFor?: Set<string>;
    } = {},
  ) {
    const hostedEnv = parseEnv({
      APP_MODE: 'hosted',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/nodus',
      SUPABASE_URL: TEST_SUPABASE_URL,
      SUPABASE_SERVICE_ROLE_KEY: TEST_SERVICE_KEY,
      CRON_SECRET: options.cronSecret,
      PENDING_UPLOAD_TTL_SECONDS: '300',
    });

    const storage = makeStorageMock(objects, { failDeleteFor: options.failDeleteFor });
    const quota = new HostedQuotaPolicy({
      db: dbCtx.db,
      timeZone: 'Asia/Jakarta',
      maxDocumentRetriesPerDay: 3,
      nowFn: options.nowRef ? () => options.nowRef!.current : undefined,
    });
    const auth: AuthProvider = {
      async authenticate(req) {
        const userId = req.headers.get('x-test-user') ?? 'du-u1';
        const email = req.headers.get('x-test-email') ?? 'du1@example.com';
        return { userId, email, role: 'user' };
      },
    };

    const app = createApp({
      env: hostedEnv,
      db: dbCtx,
      adapters: { auth, storage, quota },
      llm: new LlmService(new MockLlmProvider(), hostedEnv),
    });

    return { app, storage, quota };
  }

  it('mendukung upload-url -> finalize idempoten, isolasi user, dan menghapus file palsu dengan refund kuota', async () => {
    const objects = new Map<string, Uint8Array>();
    const { app } = makeHostedApp(objects);

    await dbCtx.db
      .insert(allowlist)
      .values({
        email: 'du1@example.com',
        role: 'user',
        daily_upload_quota: 2,
        daily_quiz_quota: 5,
        active: true,
      })
      .onConflictDoNothing();

    await createSession('du-u1', dbCtx.db, { id: 'du-sess-1', title: 'Sesi Direct Upload' });

    // 1. Minta upload-url untuk berkas valid (.txt)
    const req1 = await app.request('/api/sessions/du-sess-1/documents/upload-url', {
      method: 'POST',
      headers: {
        'x-test-user': 'du-u1',
        'x-test-email': 'du1@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file_name: 'catatan.txt', file_size: 20 }),
    });
    expect(req1.status).toBe(201);
    const spec1 = (await req1.json()) as {
      upload_id: string;
      upload_url: string;
      storage_path: string;
    };
    expect(spec1.storage_path).toBe(`sessions/du-sess-1/${spec1.upload_id}`);

    // Simulasikan PUT langsung ke storage
    objects.set(spec1.storage_path, new TextEncoder().encode('Isi catatan kuliah.'));

    // User lain tidak bisa mem-finalize upload_id milik du-u1
    const intruderFin = await app.request('/api/sessions/du-sess-1/documents/finalize', {
      method: 'POST',
      headers: {
        'x-test-user': 'du-attacker',
        'x-test-email': 'attacker@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ upload_id: spec1.upload_id, file_name: 'catatan.txt' }),
    });
    expect(intruderFin.status).toBe(404);

    // Finalize ganda bersifat idempoten (201 lalu 200 dengan ID dokumen sama)
    const fin1 = await app.request('/api/sessions/du-sess-1/documents/finalize', {
      method: 'POST',
      headers: {
        'x-test-user': 'du-u1',
        'x-test-email': 'du1@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ upload_id: spec1.upload_id, file_name: 'catatan.txt' }),
    });
    expect(fin1.status).toBe(201);
    const doc1 = ((await fin1.json()) as { document: { id: string } }).document;

    const fin2 = await app.request('/api/sessions/du-sess-1/documents/finalize', {
      method: 'POST',
      headers: {
        'x-test-user': 'du-u1',
        'x-test-email': 'du1@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ upload_id: spec1.upload_id, file_name: 'catatan.txt' }),
    });
    expect(fin2.status).toBe(200);
    const doc2 = ((await fin2.json()) as { document: { id: string } }).document;
    expect(doc2.id).toBe(doc1.id);

    // 2. Upload-url dengan magic bytes palsu saat finalize -> 400, objek dihapus, kuota dikembalikan
    const reqBad = await app.request('/api/sessions/du-sess-1/documents/upload-url', {
      method: 'POST',
      headers: {
        'x-test-user': 'du-u1',
        'x-test-email': 'du1@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file_name: 'palsu.pdf', file_size: 16 }),
    });
    expect(reqBad.status).toBe(201);
    const specBad = (await reqBad.json()) as { upload_id: string; storage_path: string };
    objects.set(specBad.storage_path, new Uint8Array([0x00, 0x01, 0x02, 0x03]));

    const finBad = await app.request('/api/sessions/du-sess-1/documents/finalize', {
      method: 'POST',
      headers: {
        'x-test-user': 'du-u1',
        'x-test-email': 'du1@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ upload_id: specBad.upload_id, file_name: 'palsu.pdf' }),
    });
    expect(finBad.status).toBe(400);
    expect(objects.has(specBad.storage_path)).toBe(false);

    // Pastikan kuota ke-2 masih tersedia setelah refund (usage_log tetap ada dengan refunded_at != null)
    const reqAfterRefund = await app.request('/api/sessions/du-sess-1/documents/upload-url', {
      method: 'POST',
      headers: {
        'x-test-user': 'du-u1',
        'x-test-email': 'du1@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file_name: 'valid2.txt', file_size: 12 }),
    });
    expect(reqAfterRefund.status).toBe(201);

    const logs = await dbCtx.db.select().from(usageLog).where(eq(usageLog.user_id, 'du-u1'));
    expect(logs.length).toBe(3);
    expect(logs.filter((l) => l.refunded_at !== null).length).toBe(1);
  });

  it('lazy cleanup mengembalikan kuota, mencoba ulang hapus storage yang gagal, dan menang saat bersaing dengan finalize kedaluwarsa', async () => {
    const objects = new Map<string, Uint8Array>();
    const failDeleteFor = new Set<string>();
    const nowRef = { current: new Date('2026-12-18T04:00:00.000Z') };
    const { app, storage } = makeHostedApp(objects, { nowRef, failDeleteFor });

    await dbCtx.db
      .insert(allowlist)
      .values({
        email: 'lazy@example.com',
        role: 'user',
        daily_upload_quota: 1,
        daily_quiz_quota: 1,
        active: true,
      })
      .onConflictDoNothing();

    await createSession('lazy-u1', dbCtx.db, { id: 'lazy-sess', title: 'Sesi Lazy' });

    const r1 = await app.request('/api/sessions/lazy-sess/documents/upload-url', {
      method: 'POST',
      headers: {
        'x-test-user': 'lazy-u1',
        'x-test-email': 'lazy@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file_name: 'orphan.txt', file_size: 10 }),
    });
    expect(r1.status).toBe(201);
    const spec1 = (await r1.json()) as { upload_id: string; storage_path: string };
    objects.set(spec1.storage_path, new TextEncoder().encode('Orphan content'));
    failDeleteFor.add(spec1.storage_path);

    // Sebelum expired -> kuota penuh (429)
    const r2 = await app.request('/api/sessions/lazy-sess/documents/upload-url', {
      method: 'POST',
      headers: {
        'x-test-user': 'lazy-u1',
        'x-test-email': 'lazy@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file_name: 'baru.txt', file_size: 10 }),
    });
    expect(r2.status).toBe(429);

    // Lewati expires_at -> lazy cleanup mengembalikan kuota, object_deleted_at masih null karena delete gagal
    await dbCtx.db
      .update(pendingUploads)
      .set({ expires_at: new Date('2026-12-18T03:00:00.000Z') })
      .where(eq(pendingUploads.id, spec1.upload_id));

    // Uji konkurensi finalize vs cleanup pada reservasi kedaluwarsa
    const [finOutcome, cleanOutcome] = await Promise.allSettled([
      finalizePendingUpload({
        userId: 'lazy-u1',
        db: dbCtx.db,
        sessionId: 'lazy-sess',
        uploadId: spec1.upload_id,
        fileName: 'orphan.txt',
        storage,
        maxUploadBytes: 20_000_000,
        now: nowRef.current,
      }),
      cleanupExpiredPendingUploads({
        db: dbCtx.db,
        storage,
        userId: 'lazy-u1',
        now: nowRef.current,
      }),
    ]);
    expect(finOutcome.status).toBe('rejected');
    expect(cleanOutcome.status).toBe('fulfilled');

    const docs = await dbCtx.db.select().from(documents).where(eq(documents.user_id, 'lazy-u1'));
    expect(docs).toHaveLength(0);

    const [orphanRow] = await dbCtx.db
      .select()
      .from(pendingUploads)
      .where(eq(pendingUploads.id, spec1.upload_id));
    expect(orphanRow?.status).toBe('expired');
    expect(orphanRow?.object_deleted_at).toBeNull();

    // Perbaiki kegagalan storage, lalu jalankan pembersihan lagi -> object_deleted_at terisi & kuota bisa dipakai lagi
    failDeleteFor.delete(spec1.storage_path);
    const retryClean = await cleanupExpiredPendingUploads({
      db: dbCtx.db,
      storage,
      userId: 'lazy-u1',
      now: nowRef.current,
    });
    expect(retryClean.deletedObjects).toBe(1);
    expect(objects.has(spec1.storage_path)).toBe(false);

    const r3 = await app.request('/api/sessions/lazy-sess/documents/upload-url', {
      method: 'POST',
      headers: {
        'x-test-user': 'lazy-u1',
        'x-test-email': 'lazy@example.com',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file_name: 'baru.txt', file_size: 10 }),
    });
    expect(r3.status).toBe(201);
  });

  it('endpoint cron menolak tanpa/dengan secret salah, 503 bila belum diset, 404 di local, dan 200 tanpa data user', async () => {
    const objects = new Map<string, Uint8Array>();

    const localApp = createApp({
      env: localEnv,
      db: dbCtx,
      llm: new LlmService(new MockLlmProvider(), localEnv),
    });
    expect((await localApp.request('/api/internal/cleanup-uploads')).status).toBe(404);

    const noSecretApp = makeHostedApp(objects).app;
    expect((await noSecretApp.request('/api/internal/cleanup-uploads')).status).toBe(503);

    const cronApp = makeHostedApp(objects, { cronSecret: 'super-strong-cron-secret' }).app;
    expect((await cronApp.request('/api/internal/cleanup-uploads')).status).toBe(401);
    expect(
      (
        await cronApp.request('/api/internal/cleanup-uploads', {
          headers: { Authorization: 'Bearer short' },
        })
      ).status,
    ).toBe(401);

    const okRes = await cronApp.request('/api/internal/cleanup-uploads', {
      headers: { Authorization: 'Bearer super-strong-cron-secret' },
    });
    expect(okRes.status).toBe(200);
    expect(await okRes.json()).toEqual({
      ok: true,
      expired_count: 0,
      deleted_objects: 0,
    });
  });
});
