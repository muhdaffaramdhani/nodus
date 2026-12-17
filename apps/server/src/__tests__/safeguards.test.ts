import { Hono } from 'hono';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { LocalQuotaPolicy, LocalStorageProvider, type AuthProvider } from '../adapters/index.js';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';
import { sanitizeErrorMessage } from '../lib/error-logger.js';
import { LlmService } from '../llm/client.js';
import { MockLlmProvider } from '../llm/mock-provider.js';
import { createRateLimitMiddleware, resolveClientIp } from '../middleware/rate-limit.js';

describe('Safeguards: rate limit, IP spoofing, memory bounds, & error logging (Task 6.8)', () => {
  let dbCtx: DatabaseContext;

  beforeAll(async () => {
    const env = parseEnv({ APP_MODE: 'local' });
    dbCtx = await createDatabase(env, { pgliteDataDir: ':memory:' });
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  function makeAppWithUserHeader(overrides: Record<string, string>) {
    const env = parseEnv({ APP_MODE: 'local', ...overrides });
    const generateSpy = vi.fn(async () => ({
      text: '{}',
      tokens_in: 1,
      tokens_out: 1,
      model: 'mock',
    }));
    const llm = new LlmService({ generate: generateSpy }, env);
    const auth: AuthProvider = {
      async authenticate(req) {
        const uid = req.headers.get('x-test-user') ?? 'u-default';
        return { userId: uid, email: `${uid}@example.com`, role: 'user' };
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
      llm,
    });
    return { app, generateSpy };
  }

  it('mengembalikan 429 dengan Retry-After, memisahkan kuota per user, dan tidak memanggil LLM saat ditolak', async () => {
    const { app, generateSpy } = makeAppWithUserHeader({
      RATE_LIMIT_ENABLED: 'true',
      RATE_LIMIT_WINDOW_SECONDS: '60',
      RATE_LIMIT_API_MAX: '50',
      RATE_LIMIT_HEAVY_MAX: '2',
    });

    // User A: 2 kali lolos (meski 404 karena sesi tidak ada, tetap dihitung pada heavy endpoint)
    const a1 = await app.request('/api/sessions/s-none/quizzes/generate', {
      method: 'POST',
      headers: { 'x-test-user': 'user-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    const a2 = await app.request('/api/sessions/s-none/quizzes/generate', {
      method: 'POST',
      headers: { 'x-test-user': 'user-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(a1.status).toBe(404);
    expect(a2.status).toBe(404);

    // User A ke-3 -> 429 + Retry-After, tanpa memanggil LLM
    const a3 = await app.request('/api/sessions/s-none/quizzes/generate', {
      method: 'POST',
      headers: { 'x-test-user': 'user-a', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(a3.status).toBe(429);
    const retryAfter = Number.parseInt(a3.headers.get('Retry-After') ?? '0', 10);
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(generateSpy).not.toHaveBeenCalled();

    // User B tetap dapat mengakses endpoint yang sama (bucket terpisah)
    const b1 = await app.request('/api/sessions/s-none/quizzes/generate', {
      method: 'POST',
      headers: { 'x-test-user': 'user-b', 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    expect(b1.status).toBe(404);
  });

  it('mengabaikan header IP palsu saat bukan di Vercel dan memakai x-vercel-forwarded-for di Vercel', async () => {
    const publicApp = new Hono();
    publicApp.use(
      '/pub',
      createRateLimitMiddleware({
        enabled: true,
        windowSeconds: 60,
        maxRequests: 2,
        keyFn: (c) => `ip:${resolveClientIp(c, false)}`,
      }),
    );
    publicApp.get('/pub', (c) => c.json({ ok: true }));

    // Klien mencoba memalsukan X-Forwarded-For & X-Vercel-Forwarded-For di mode lokal
    const r1 = await publicApp.request('/pub', {
      headers: { 'X-Forwarded-For': '1.1.1.1', 'X-Vercel-Forwarded-For': '1.1.1.1' },
    });
    const r2 = await publicApp.request('/pub', {
      headers: { 'X-Forwarded-For': '2.2.2.2', 'X-Vercel-Forwarded-For': '2.2.2.2' },
    });
    const r3 = await publicApp.request('/pub', {
      headers: { 'X-Forwarded-For': '3.3.3.3', 'X-Vercel-Forwarded-For': '3.3.3.3' },
    });

    expect(r1.status).toBe(200);
    expect(r2.status).toBe(200);
    expect(r3.status).toBe(429);

    // Di Vercel, x-vercel-forwarded-for dipakai
    const vercelApp = new Hono();
    vercelApp.get('/ip', (c) => c.json({ ip: resolveClientIp(c, true) }));
    const vRes = await vercelApp.request('/ip', {
      headers: { 'x-vercel-forwarded-for': '203.0.113.9, 10.0.0.1' },
    });
    expect((await vRes.json()) as { ip: string }).toEqual({ ip: '203.0.113.9' });
  });

  it('membatasi pertumbuhan memori pada key acak dan mendukung RATE_LIMIT_ENABLED=false', async () => {
    let counter = 0;
    const floodApp = new Hono();
    floodApp.use(
      '/flood',
      createRateLimitMiddleware({
        enabled: true,
        windowSeconds: 60,
        maxRequests: 5,
        maxEntries: 10,
        keyFn: () => `rand:${counter++}`,
      }),
    );
    floodApp.get('/flood', (c) => c.json({ ok: true }));

    for (let i = 0; i < 30; i++) {
      const res = await floodApp.request('/flood');
      expect(res.status).toBe(200);
    }

    // RATE_LIMIT_ENABLED=false menonaktifkan batas sepenuhnya
    const { app } = makeAppWithUserHeader({
      RATE_LIMIT_ENABLED: 'false',
      RATE_LIMIT_API_MAX: '1',
      RATE_LIMIT_HEAVY_MAX: '1',
    });
    for (let i = 0; i < 5; i++) {
      const res = await app.request('/api/me', { headers: { 'x-test-user': 'no-limit-u' } });
      expect(res.status).toBe(200);
    }
  });

  it('loop chunk normal tidak terkena batas default (20 req/menit) dan /health tidak dibatasi', async () => {
    const { app } = makeAppWithUserHeader({});
    for (let i = 0; i < 6; i++) {
      const res = await app.request('/api/sessions/s-none/documents/d-none/process', {
        method: 'POST',
        headers: { 'x-test-user': 'loop-u', 'Content-Type': 'application/json' },
        body: JSON.stringify({ expected_chunk: i }),
      });
      expect(res.status).not.toBe(429);
    }

    const healthRes = await app.request('/health');
    expect(healthRes.status).toBe(200);
  });

  it('mensanitasi secret di error logger dan mengembalikan 500 generik tanpa stack trace', async () => {
    const sanitized = sanitizeErrorMessage(
      'Gagal konek postgresql://postgres:supersecretpass@db.supabase.co:5432/postgres dengan Bearer eyJhbGciOiJIUzI1NiJ9.abc.def',
    );
    expect(sanitized).not.toContain('supersecretpass');
    expect(sanitized).not.toContain('eyJhbGciOiJIUzI1NiJ9');
    expect(sanitized).toContain('[REDACTED]');

    const env = parseEnv({ APP_MODE: 'local' });
    const brokenAuth: AuthProvider = {
      async authenticate() {
        throw new Error('Boom internal secret=my-secret-value');
      },
    };
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const app = createApp({
        env,
        db: dbCtx,
        adapters: {
          auth: brokenAuth,
          storage: new LocalStorageProvider('./data'),
          quota: new LocalQuotaPolicy(),
        },
        llm: new LlmService(new MockLlmProvider(), env),
      });
      const res = await app.request('/api/me');
      expect(res.status).toBe(500);
      const body = (await res.json()) as { error: string; request_id?: string };
      expect(body.error).toBe('Terjadi kesalahan pada server.');
      expect(body.request_id).toBeTruthy();
      expect(JSON.stringify(body)).not.toContain('my-secret-value');
      expect(errSpy).toHaveBeenCalledTimes(1);
    } finally {
      errSpy.mockRestore();
    }
  });
});
