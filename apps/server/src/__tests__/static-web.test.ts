import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { resolveStaticFilePath } from '../lib/static-web.js';
import { LlmService } from '../llm/client.js';
import { MockLlmProvider } from '../llm/mock-provider.js';

describe('Static web serving (WEB_DIST_DIR) & path traversal protection (Task 6.9)', () => {
  let tempDist: string;
  let dbCtx: DatabaseContext;

  beforeAll(async () => {
    tempDist = await mkdtemp(path.join(os.tmpdir(), 'nodus-webdist-'));
    await mkdir(path.join(tempDist, 'assets'), { recursive: true });
    await writeFile(
      path.join(tempDist, 'index.html'),
      '<!doctype html><html><body>Nodus</body></html>',
    );
    await writeFile(path.join(tempDist, 'assets', 'app-abc123.js'), 'console.log("ok");');

    const env = parseEnv({ APP_MODE: 'local' });
    dbCtx = await createDatabase(env, { pgliteDataDir: ':memory:' });
  });

  afterAll(async () => {
    await dbCtx.close();
    await rm(tempDist, { recursive: true, force: true });
  });

  it('menolak path traversal pada resolveStaticFilePath', () => {
    expect(resolveStaticFilePath(tempDist, '/../etc/passwd')).toBeNull();
    expect(resolveStaticFilePath(tempDist, '/assets/../../.env')).toBeNull();
    expect(resolveStaticFilePath(tempDist, '/%2e%2e/.env')).toBeNull();
    expect(resolveStaticFilePath(tempDist, '/assets\\..\\secret')).toBeNull();
    expect(resolveStaticFilePath(tempDist, '/assets/app-abc123.js')).toBe(
      path.join(tempDist, 'assets', 'app-abc123.js'),
    );
  });

  it('menyajikan aset statis, fallback SPA, header keamanan, dan tidak menimpa /api serta /health', async () => {
    const env = parseEnv({ APP_MODE: 'local', WEB_DIST_DIR: tempDist });
    const auth: AuthProvider = {
      async authenticate() {
        return { userId: 'web-u1', email: 'web@example.com', role: 'user' };
      },
    };
    const app = createApp({
      env,
      db: dbCtx,
      adapters: {
        auth,
        storage: new LocalStorageProvider('./data'),
        quota: new LocalQuotaPolicy(),
      },
      llm: new LlmService(new MockLlmProvider(), env),
    });

    // /health dan /api/* tetap ditangani API
    const healthRes = await app.request('/health');
    expect(healthRes.status).toBe(200);
    expect((await healthRes.json()) as { ok: boolean }).toMatchObject({ ok: true });

    const apiRes = await app.request('/api/auth/config');
    expect(apiRes.status).toBe(200);
    expect((await apiRes.json()) as { mode: string }).toEqual({ mode: 'local' });

    // Aset ber-hash memiliki cache panjang + header keamanan
    const assetRes = await app.request('/assets/app-abc123.js');
    expect(assetRes.status).toBe(200);
    expect(assetRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(assetRes.headers.get('x-content-type-options')).toBe('nosniff');

    // Fallback SPA ke index.html tanpa cache
    const spaRes = await app.request('/sessions/some-uuid');
    expect(spaRes.status).toBe(200);
    expect(spaRes.headers.get('cache-control')).toBe('no-cache, no-store, must-revalidate');
    expect(spaRes.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect(await spaRes.text()).toContain('Nodus');

    // Path traversal & dotfile via HTTP ditolak 400
    const badRes = await app.request('/assets/%5c..%5c.env');
    expect(badRes.status).toBe(400);
    const dotfileRes = await app.request('/.env');
    expect(dotfileRes.status).toBe(400);
  });
});
