import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv, validateHostedCorsOrigin } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { allowlist } from '../db/schema.js';
import { LlmService } from '../llm/client.js';
import { MockLlmProvider } from '../llm/mock-provider.js';
import {
  parseAndValidateAdminEmails,
  seedAdminAllowlistManual,
} from '../repositories/allowlist-repository.js';

describe('CORS & hosted env validation (Task 6.7)', () => {
  const baseHostedEnv = {
    APP_MODE: 'hosted',
    DATABASE_URL: 'postgresql://user:pass@localhost:5432/nodus',
    SUPABASE_URL: 'https://proj.supabase.co',
    SUPABASE_ANON_KEY: 'anon-key-placeholder',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-placeholder',
    LLM_MODE: 'mock',
  };

  it('menerima CORS_ORIGIN kosong atau daftar eksak HTTPS pada mode hosted', () => {
    const emptyRes = validateHostedCorsOrigin(undefined);
    expect(emptyRes).toEqual({ ok: true, origins: [] });

    const multiRes = validateHostedCorsOrigin('https://nodus.example.com, https://app.nodus.id');
    expect(multiRes).toEqual({
      ok: true,
      origins: ['https://nodus.example.com', 'https://app.nodus.id'],
    });

    const parsed = parseEnv({
      ...baseHostedEnv,
      CORS_ORIGIN: 'https://nodus.example.com,https://app.nodus.id',
    });
    expect(parsed.CORS_ORIGIN).toBe('https://nodus.example.com,https://app.nodus.id');
  });

  it('menolak konfigurasi CORS_ORIGIN tidak valid pada mode hosted (*, http, path, koma berlebih)', () => {
    expect(() => parseEnv({ ...baseHostedEnv, CORS_ORIGIN: '*' })).toThrow();
    expect(() => parseEnv({ ...baseHostedEnv, CORS_ORIGIN: 'https://*.vercel.app' })).toThrow();
    expect(() => parseEnv({ ...baseHostedEnv, CORS_ORIGIN: 'http://nodus.example.com' })).toThrow();
    expect(() =>
      parseEnv({ ...baseHostedEnv, CORS_ORIGIN: 'https://nodus.example.com/' }),
    ).toThrow();
    expect(() =>
      parseEnv({ ...baseHostedEnv, CORS_ORIGIN: 'https://nodus.example.com,,' }),
    ).toThrow();
  });

  let corsDbCtx: DatabaseContext;

  beforeAll(async () => {
    corsDbCtx = await createDatabase(parseEnv({ APP_MODE: 'local' }), {
      pgliteDataDir: ':memory:',
    });
  });

  afterAll(async () => {
    await corsDbCtx.close();
  });

  it('hanya mengirim CORS dan credentials untuk origin yang cocok persis tanpa me-reflect origin lain', async () => {
    const localEnv = parseEnv({
      APP_MODE: 'local',
      CORS_ORIGIN: 'https://app.nodus.id,https://nodus.example.com',
    });
    const auth: AuthProvider = {
      async authenticate() {
        return { userId: 'cors-u1', email: 'cors@example.com', role: 'user' };
      },
    };
    const app = createApp({
      env: localEnv,
      db: corsDbCtx,
      adapters: {
        auth,
        storage: new LocalStorageProvider('./data'),
        quota: new LocalQuotaPolicy(),
      },
      llm: new LlmService(new MockLlmProvider(), localEnv),
    });

    const allowedRes = await app.request('/api/auth/config', {
      headers: { Origin: 'https://app.nodus.id' },
    });
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers.get('access-control-allow-origin')).toBe('https://app.nodus.id');
    expect(allowedRes.headers.get('access-control-allow-credentials')).toBe('true');

    const rejectedGet = await app.request('/api/auth/config', {
      headers: { Origin: 'https://preview-abc.vercel.app' },
    });
    expect(rejectedGet.status).toBe(200);
    expect(rejectedGet.headers.get('access-control-allow-origin')).toBeNull();
    expect(rejectedGet.headers.get('access-control-allow-credentials')).toBeNull();

    const rejectedPreflight = await app.request('/api/auth/config', {
      method: 'OPTIONS',
      headers: {
        Origin: 'https://preview-abc.vercel.app',
        'Access-Control-Request-Method': 'GET',
      },
    });
    expect(rejectedPreflight.status).toBe(403);
    expect(rejectedPreflight.headers.get('access-control-allow-origin')).toBeNull();
    expect(rejectedPreflight.headers.get('access-control-allow-credentials')).toBeNull();
  });
});

describe('Manual db:seed-admin idempotency & validation (Task 6.7)', () => {
  let dbCtx: DatabaseContext;

  beforeAll(async () => {
    const env = parseEnv({ APP_MODE: 'local' });
    dbCtx = await createDatabase(env, { pgliteDataDir: ':memory:' });
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  it('menolak ADMIN_EMAILS kosong atau format tidak valid', () => {
    expect(() => parseAndValidateAdminEmails(undefined)).toThrow(/wajib diisi/i);
    expect(() => parseAndValidateAdminEmails('   ')).toThrow(/wajib diisi/i);
    expect(() => parseAndValidateAdminEmails('admin@example.com, bukan-email')).toThrow(
      /tidak valid/i,
    );
    expect(() => parseAndValidateAdminEmails('admin@example.com,')).toThrow(/kosong/i);
  });

  it('menambah admin baru dengan ON CONFLICT DO NOTHING tanpa mengaktifkan ulang atau menaikkan role akun lama', async () => {
    await dbCtx.db.insert(allowlist).values([
      { email: 'inactive-admin@example.com', role: 'admin', active: false },
      { email: 'regular-user@example.com', role: 'user', active: true },
    ]);

    const res = await seedAdminAllowlistManual(
      dbCtx.db,
      ' NewAdmin@Example.com , inactive-admin@example.com, regular-user@example.com, newadmin@example.com ',
    );

    expect(res).toEqual({ total: 3, added: 1, skipped: 2 });

    const [newAdmin] = await dbCtx.db
      .select()
      .from(allowlist)
      .where(eq(allowlist.email, 'newadmin@example.com'));
    expect(newAdmin?.role).toBe('admin');
    expect(newAdmin?.active).toBe(true);

    const [inactiveAdmin] = await dbCtx.db
      .select()
      .from(allowlist)
      .where(eq(allowlist.email, 'inactive-admin@example.com'));
    expect(inactiveAdmin?.active).toBe(false);

    const [regularUser] = await dbCtx.db
      .select()
      .from(allowlist)
      .where(eq(allowlist.email, 'regular-user@example.com'));
    expect(regularUser?.role).toBe('user');
  });
});
