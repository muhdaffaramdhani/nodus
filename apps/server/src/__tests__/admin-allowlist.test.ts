import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  adminUsageSummarySchema,
  allowlistListResponseSchema,
  MAX_DAILY_QUOTA,
} from '@nodus/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { allowlist } from '../db/schema.js';
import { LlmService } from '../llm/client.js';
import { MockLlmProvider } from '../llm/mock-provider.js';
import { logUsage } from '../repositories/index.js';

describe('Admin allowlist & usage endpoints (Task 6.3)', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-admin-'));
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeTestApp() {
    const auth: AuthProvider = {
      async authenticate(req) {
        const role = req.headers.get('x-test-role') === 'admin' ? 'admin' : 'user';
        const email = req.headers.get('x-test-email') ?? 'user@example.com';
        return { userId: `uid-${email}`, email, role };
      },
    };

    return createApp({
      env: localEnv,
      db: dbCtx,
      adapters: {
        auth,
        storage: new LocalStorageProvider(tempDir),
        quota: new LocalQuotaPolicy(),
      },
      llm: new LlmService(new MockLlmProvider(), localEnv),
    });
  }

  it('menolak non-admin (403) pada seluruh endpoint /api/admin/*', async () => {
    const app = makeTestApp();
    const headers = { 'x-test-role': 'user', 'x-test-email': 'member@example.com' };

    expect((await app.request('/api/admin/allowlist', { headers })).status).toBe(403);
    expect(
      (
        await app.request('/api/admin/allowlist', {
          method: 'POST',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: 'baru@example.com' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await app.request('/api/admin/allowlist/other@example.com', {
          method: 'PATCH',
          headers: { ...headers, 'Content-Type': 'application/json' },
          body: JSON.stringify({ active: false }),
        })
      ).status,
    ).toBe(403);
    expect((await app.request('/api/admin/usage', { headers })).status).toBe(403);
  });

  it('mendukung tambah/ubah allowlist, menolak duplikat, menolak kuota tidak valid, dan menegakkan anti-lockout', async () => {
    const app = makeTestApp();
    await dbCtx.db
      .insert(allowlist)
      .values({ email: 'admin1@example.com', role: 'admin', active: true })
      .onConflictDoNothing();

    const adminHeaders = {
      'x-test-role': 'admin',
      'x-test-email': 'admin1@example.com',
      'Content-Type': 'application/json',
    };

    // Tambah email dengan huruf besar & spasi -> dinormalisasi
    const createRes = await app.request('/api/admin/allowlist', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        email: '  Dosen@Example.COM ',
        role: 'user',
        daily_upload_quota: 25,
        daily_quiz_quota: 50,
      }),
    });
    expect(createRes.status).toBe(201);

    // Duplikat ditolak 409
    const dupRes = await app.request('/api/admin/allowlist', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ email: 'dosen@example.com' }),
    });
    expect(dupRes.status).toBe(409);

    // Kuota tidak valid (negatif / desimal / melebihi batas) ditolak 400
    for (const badQuota of [-1, 1.5, MAX_DAILY_QUOTA + 1]) {
      const badRes = await app.request('/api/admin/allowlist/dosen@example.com', {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ daily_upload_quota: badQuota }),
      });
      expect(badRes.status).toBe(400);
    }

    // Admin tidak bisa menonaktifkan atau menurunkan role dirinya sendiri
    const selfDeactivate = await app.request('/api/admin/allowlist/admin1@example.com', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ active: false }),
    });
    expect(selfDeactivate.status).toBe(400);

    const selfDemote = await app.request('/api/admin/allowlist/admin1@example.com', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ role: 'user' }),
    });
    expect(selfDemote.status).toBe(400);

    // Admin lain (atau panggilan dengan email admin2) tidak boleh menonaktifkan admin aktif terakhir
    const lastAdminDemote = await app.request('/api/admin/allowlist/admin1@example.com', {
      method: 'PATCH',
      headers: { ...adminHeaders, 'x-test-email': 'admin-external@example.com' },
      body: JSON.stringify({ active: false }),
    });
    expect(lastAdminDemote.status).toBe(400);

    // Tambah admin2, maka sekarang ada 2 admin aktif -> admin1 boleh menonaktifkan admin2
    await app.request('/api/admin/allowlist', {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ email: 'admin2@example.com', role: 'admin' }),
    });
    const deactivateAdmin2 = await app.request('/api/admin/allowlist/admin2@example.com', {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ active: false }),
    });
    expect(deactivateAdmin2.status).toBe(200);

    const listRes = await app.request('/api/admin/allowlist', {
      headers: { 'x-test-role': 'admin', 'x-test-email': 'admin1@example.com' },
    });
    expect(listRes.status).toBe(200);
    const listBody = allowlistListResponseSchema.parse(await listRes.json());
    expect(listBody.entries.map((e) => e.email)).toEqual([
      'admin1@example.com',
      'admin2@example.com',
      'dosen@example.com',
    ]);
  });

  it('menghitung ringkasan pemakaian secara agregat dari usage_log', async () => {
    const app = makeTestApp();
    await logUsage('u1', dbCtx.db, {
      id: 'adm-u-1',
      action: 'extract',
      tokens_in: 1200,
      tokens_out: 300,
    });
    await logUsage('u2', dbCtx.db, {
      id: 'adm-u-2',
      action: 'quiz',
      tokens_in: 800,
      tokens_out: 250,
    });

    const res = await app.request('/api/admin/usage', {
      headers: { 'x-test-role': 'admin', 'x-test-email': 'admin1@example.com' },
    });
    expect(res.status).toBe(200);
    const body = adminUsageSummarySchema.parse(await res.json());
    expect(body.total_requests).toBeGreaterThanOrEqual(2);
    expect(body.today_requests).toBeGreaterThanOrEqual(2);
    expect(body.total_tokens_in).toBeGreaterThanOrEqual(2000);
    expect(body.total_tokens_out).toBeGreaterThanOrEqual(550);
    expect(body.by_action.some((a) => a.action === 'extract')).toBe(true);
    expect(body.by_action.some((a) => a.action === 'quiz')).toBe(true);
    expect(body.by_account.some((a) => a.user_id === 'u1' && a.total_tokens_in >= 1200)).toBe(true);
  });

  it('mengelompokkan doc_retry dan mereset kuota harian tanpa menghapus riwayat token', async () => {
    const app = makeTestApp();
    await logUsage('u-reset', dbCtx.db, {
      id: 'adm-r-1',
      action: 'doc_retry:11111111-1111-1111-1111-111111111111',
      tokens_in: 0,
      tokens_out: 0,
    });
    await logUsage('u-reset', dbCtx.db, {
      id: 'adm-r-2',
      action: 'doc_retry:22222222-2222-2222-2222-222222222222',
      tokens_in: 0,
      tokens_out: 0,
    });
    await logUsage('u-reset', dbCtx.db, {
      id: 'adm-r-3',
      action: 'quota_upload',
      tokens_in: 0,
      tokens_out: 0,
    });
    await logUsage('u-reset', dbCtx.db, {
      id: 'adm-r-4',
      action: 'process_document_step',
      tokens_in: 500,
      tokens_out: 150,
    });

    const usageBefore = await app.request('/api/admin/usage', {
      headers: { 'x-test-role': 'admin', 'x-test-email': 'admin1@example.com' },
    });
    expect(usageBefore.status).toBe(200);
    const beforeBody = adminUsageSummarySchema.parse(await usageBefore.json());
    const docRetryEntry = beforeBody.by_action.find((a) => a.action === 'doc_retry');
    expect(docRetryEntry?.count).toBe(2);
    expect(beforeBody.by_action.some((a) => a.action.startsWith('doc_retry:'))).toBe(false);

    // Non-admin ditolak
    const nonAdminReset = await app.request('/api/admin/quota/reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-test-role': 'user',
        'x-test-email': 'dosen@example.com',
      },
      body: JSON.stringify({ scope: 'all' }),
    });
    expect(nonAdminReset.status).toBe(403);

    // Admin mereset semua kuota hari ini
    const resetRes = await app.request('/api/admin/quota/reset', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-test-role': 'admin',
        'x-test-email': 'admin1@example.com',
      },
      body: JSON.stringify({ scope: 'all' }),
    });
    expect(resetRes.status).toBe(200);
    const resetBody = (await resetRes.json()) as { reset_count: number; scope: string };
    expect(resetBody.scope).toBe('all');
    expect(resetBody.reset_count).toBeGreaterThanOrEqual(3);

    // Riwayat token LLM tetap utuh setelah reset kuota
    const usageAfter = await app.request('/api/admin/usage', {
      headers: { 'x-test-role': 'admin', 'x-test-email': 'admin1@example.com' },
    });
    const afterBody = adminUsageSummarySchema.parse(await usageAfter.json());
    const accAfter = afterBody.by_account.find((a) => a.user_id === 'u-reset');
    expect(accAfter?.today_upload_used).toBe(0);
    expect(accAfter?.total_tokens_in).toBe(500);
    expect(accAfter?.total_tokens_out).toBe(150);
  });

  it('menghapus email user dengan perlindungan anti-lockout', async () => {
    const app = makeTestApp();
    const adminHeaders = {
      'x-test-role': 'admin',
      'x-test-email': 'admin1@example.com',
    };

    // Tidak bisa menghapus diri sendiri
    const selfDelete = await app.request('/api/admin/allowlist/admin1%40example.com', {
      method: 'DELETE',
      headers: adminHeaders,
    });
    expect(selfDelete.status).toBe(400);

    // Non-admin ditolak
    const nonAdminDelete = await app.request('/api/admin/allowlist/dosen%40example.com', {
      method: 'DELETE',
      headers: { 'x-test-role': 'user', 'x-test-email': 'dosen@example.com' },
    });
    expect(nonAdminDelete.status).toBe(403);

    // Hapus user biasa berhasil
    const okDelete = await app.request('/api/admin/allowlist/dosen%40example.com', {
      method: 'DELETE',
      headers: adminHeaders,
    });
    expect(okDelete.status).toBe(200);

    // Hapus ulang mengembalikan 404
    const missingDelete = await app.request('/api/admin/allowlist/dosen%40example.com', {
      method: 'DELETE',
      headers: adminHeaders,
    });
    expect(missingDelete.status).toBe(404);
  });
});
