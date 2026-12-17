import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from 'jose';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  HostedAuthProvider,
  HostedStubQuotaPolicy,
  HostedStubStorageProvider,
} from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { allowlist } from '../db/schema.js';
import { LlmService } from '../llm/client.js';
import { MockLlmProvider } from '../llm/mock-provider.js';
import { seedAdminAllowlist } from '../repositories/index.js';

const SUPABASE_URL = 'https://test-project.supabase.co';
const ISSUER = `${SUPABASE_URL}/auth/v1`;

function makeUnsignedNoneJwt(payload: Record<string, unknown>): string {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${header}.${body}.`;
}

describe('HostedAuthProvider, allowlist, & /api/auth/config (Task 6.2)', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;
  let tempDir: string;
  let privateKey: CryptoKey;
  let otherPrivateKey: CryptoKey;
  let publicJwk: JWK;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
    tempDir = await mkdtemp(path.join(os.tmpdir(), 'nodus-hosted-auth-'));

    const pair = await generateKeyPair('ES256');
    privateKey = pair.privateKey;
    publicJwk = await exportJWK(pair.publicKey);
    publicJwk.kid = 'test-key-1';
    publicJwk.alg = 'ES256';
    publicJwk.use = 'sig';

    const otherPair = await generateKeyPair('ES256');
    otherPrivateKey = otherPair.privateKey;
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDir, { recursive: true, force: true });
  });

  function makeHostedApp() {
    const hostedEnv = parseEnv({
      APP_MODE: 'hosted',
      DATABASE_URL: 'postgres://user:supersecret@localhost:5432/nodus',
      SUPABASE_URL,
      SUPABASE_ANON_KEY: 'sb_publishable_test_public_key',
      SUPABASE_SERVICE_ROLE_KEY: 'mock-service-role-do-not-expose',
      LLM_API_KEY: 'mock-llm-value-do-not-expose',
      ADMIN_EMAILS: 'admin1@example.com, Admin2@Example.com',
    });

    const jwksGetKey = createLocalJWKSet({ keys: [publicJwk] });
    const auth = new HostedAuthProvider({
      supabaseUrl: SUPABASE_URL,
      db: dbCtx.db,
      jwksGetKey,
    });

    return createApp({
      env: hostedEnv,
      db: dbCtx,
      adapters: {
        auth,
        storage: new HostedStubStorageProvider(),
        quota: new HostedStubQuotaPolicy(),
      },
      llm: new LlmService(new MockLlmProvider(), hostedEnv),
    });
  }

  async function signTestJwt(
    claims: Record<string, unknown>,
    options: {
      key?: CryptoKey;
      issuer?: string;
      audience?: string;
      expiresIn?: string | number;
    } = {},
  ): Promise<string> {
    return new SignJWT(claims)
      .setProtectedHeader({ alg: 'ES256', kid: 'test-key-1' })
      .setIssuedAt()
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience(options.audience ?? 'authenticated')
      .setExpirationTime(options.expiresIn ?? '10m')
      .sign(options.key ?? privateKey);
  }

  it('memvalidasi JWT, mencocokkan allowlist case-insensitive, dan membaca role hanya dari DB', async () => {
    const app = makeHostedApp();
    await seedAdminAllowlist(dbCtx.db, 'admin1@example.com, Admin2@Example.com');

    await dbCtx.db
      .insert(allowlist)
      .values({ email: 'member@example.com', role: 'user', active: true })
      .onConflictDoNothing();

    // Token mencantumkan role='admin' di klaim/metadata, tetapi DB adalah 'user'
    const memberToken = await signTestJwt({
      sub: 'uuid-member-1',
      email: '  Member@Example.COM  ',
      role: 'admin',
      user_metadata: { role: 'admin' },
    });

    const memberRes = await app.request('/api/me', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(memberRes.status).toBe(200);
    expect(await memberRes.json()).toEqual({
      user_id: 'uuid-member-1',
      email: 'member@example.com',
      role: 'user',
    });

    // Admin dari ADMIN_EMAILS mendapat role='admin' dari DB
    const adminToken = await signTestJwt({
      sub: 'uuid-admin-2',
      email: 'admin2@example.com',
    });
    const adminRes = await app.request('/api/admin/ping', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(adminRes.status).toBe(200);
  });

  it('menolak JWT kedaluwarsa, issuer salah, audience salah, tanda tangan salah, dan alg none', async () => {
    const app = makeHostedApp();
    await dbCtx.db
      .insert(allowlist)
      .values({ email: 'member@example.com', role: 'user', active: true })
      .onConflictDoNothing();

    const expiredToken = await signTestJwt(
      { sub: 'u1', email: 'member@example.com' },
      { expiresIn: Math.floor(Date.now() / 1000) - 60 },
    );
    expect(
      (await app.request('/api/me', { headers: { Authorization: `Bearer ${expiredToken}` } }))
        .status,
    ).toBe(401);

    const wrongIssuerToken = await signTestJwt(
      { sub: 'u1', email: 'member@example.com' },
      { issuer: 'https://evil.example.com/auth/v1' },
    );
    expect(
      (await app.request('/api/me', { headers: { Authorization: `Bearer ${wrongIssuerToken}` } }))
        .status,
    ).toBe(401);

    const wrongAudienceToken = await signTestJwt(
      { sub: 'u1', email: 'member@example.com' },
      { audience: 'anon' },
    );
    expect(
      (
        await app.request('/api/me', {
          headers: { Authorization: `Bearer ${wrongAudienceToken}` },
        })
      ).status,
    ).toBe(401);

    const wrongSigToken = await signTestJwt(
      { sub: 'u1', email: 'member@example.com' },
      { key: otherPrivateKey },
    );
    expect(
      (await app.request('/api/me', { headers: { Authorization: `Bearer ${wrongSigToken}` } }))
        .status,
    ).toBe(401);

    const noneAlgToken = makeUnsignedNoneJwt({
      sub: 'u1',
      email: 'member@example.com',
      iss: ISSUER,
      aud: 'authenticated',
      exp: Math.floor(Date.now() / 1000) + 600,
    });
    expect(
      (await app.request('/api/me', { headers: { Authorization: `Bearer ${noneAlgToken}` } }))
        .status,
    ).toBe(401);
  });

  it('menolak email di luar allowlist dan akun non-aktif dengan 403', async () => {
    const app = makeHostedApp();
    await dbCtx.db
      .insert(allowlist)
      .values({ email: 'inactive@example.com', role: 'user', active: false })
      .onConflictDoNothing();

    const strangerToken = await signTestJwt({
      sub: 'uuid-stranger',
      email: 'stranger@example.com',
    });
    const strangerRes = await app.request('/api/me', {
      headers: { Authorization: `Bearer ${strangerToken}` },
    });
    expect(strangerRes.status).toBe(403);
    expect(await strangerRes.json()).toMatchObject({
      error: expect.stringContaining('belum terdaftar'),
    });

    const inactiveToken = await signTestJwt({
      sub: 'uuid-inactive',
      email: 'inactive@example.com',
    });
    const inactiveRes = await app.request('/api/me', {
      headers: { Authorization: `Bearer ${inactiveToken}` },
    });
    expect(inactiveRes.status).toBe(403);
    expect(await inactiveRes.json()).toMatchObject({
      error: expect.stringContaining('dinonaktifkan'),
    });
  });

  it('/api/auth/config tidak pernah membocorkan secret di mode local maupun hosted', async () => {
    const hostedApp = makeHostedApp();
    const hostedRes = await hostedApp.request('/api/auth/config');
    expect(hostedRes.status).toBe(200);
    const hostedText = await hostedRes.text();
    expect(JSON.parse(hostedText)).toEqual({
      mode: 'hosted',
      supabaseUrl: SUPABASE_URL,
      supabaseAnonKey: 'sb_publishable_test_public_key',
    });
    expect(hostedText).not.toContain('mock-service-role-do-not-expose');
    expect(hostedText).not.toContain('supersecret');
    expect(hostedText).not.toContain('mock-llm-value-do-not-expose');

    const localApp = createApp({
      env: localEnv,
      db: dbCtx,
      llm: new LlmService(new MockLlmProvider(), localEnv),
    });
    const localRes = await localApp.request('/api/auth/config');
    expect(localRes.status).toBe(200);
    expect(await localRes.json()).toEqual({ mode: 'local' });
  });
});
