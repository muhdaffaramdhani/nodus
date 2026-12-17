import { authConfigResponseSchema, authMeResponseSchema } from '@nodus/shared';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createAdapters, type ModeAdapters } from './adapters/index.js';
import { parseCorsOrigins, type AppEnv } from './config/env.js';
import type { DatabaseContext } from './db/index.js';
import { createLlmService, type LlmService } from './llm/index.js';
import { authMiddleware, requireAdmin, type AppVariables } from './middleware/auth.js';
import { createAdminRouter } from './routes/admin.js';
import { createDocumentsRouter } from './routes/documents.js';
import { createInternalRouter } from './routes/internal.js';
import { createMergeRouter } from './routes/merge.js';
import { createNodesRouter } from './routes/nodes.js';
import { createQuizRouter } from './routes/quiz.js';
import { createSessionsRouter } from './routes/sessions.js';

export interface AppDependencies {
  env: AppEnv;
  db: DatabaseContext;
  adapters?: ModeAdapters;
  llm?: LlmService;
}

export function createApp({
  env,
  db,
  adapters = createAdapters(env, db.db),
  llm = createLlmService(env),
}: AppDependencies) {
  const app = new Hono<{ Variables: AppVariables }>();

  const allowedOrigins = parseCorsOrigins(env.APP_MODE, env.CORS_ORIGIN);

  app.use('/api/*', async (c, next) => {
    const requestOrigin = c.req.header('origin');
    const matchedOrigin = requestOrigin
      ? allowedOrigins.find((allowed) => allowed === requestOrigin)
      : undefined;

    if (matchedOrigin) {
      return cors({
        origin: matchedOrigin,
        credentials: true,
        allowMethods: ['GET', 'HEAD', 'PUT', 'POST', 'DELETE', 'PATCH'],
        allowHeaders: ['Content-Type', 'Authorization'],
      })(c, next);
    }

    if (requestOrigin) {
      c.header('Vary', 'Origin');
      if (c.req.method === 'OPTIONS') {
        return c.json({ error: 'Origin tidak diizinkan' }, 403);
      }
    }

    await next();
  });

  app.get('/health', async (c) => {
    try {
      await db.checkHealth();
      return c.json({
        ok: true,
        mode: env.APP_MODE,
        db: 'connected',
      });
    } catch {
      return c.json(
        {
          ok: false,
          mode: env.APP_MODE,
          db: 'disconnected',
        },
        503,
      );
    }
  });

  app.get('/api/auth/config', (c) => {
    if (env.APP_MODE === 'local') {
      return c.json(authConfigResponseSchema.parse({ mode: 'local' }));
    }
    if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
      return c.json({ error: 'Konfigurasi autentikasi server belum lengkap' }, 500);
    }
    return c.json(
      authConfigResponseSchema.parse({
        mode: 'hosted',
        supabaseUrl: env.SUPABASE_URL,
        supabaseAnonKey: env.SUPABASE_ANON_KEY,
      }),
    );
  });

  app.route('/api/internal', createInternalRouter({ env, db, storage: adapters.storage }));

  app.use('/api/*', authMiddleware(adapters.auth));

  app.get('/api/me', (c) => {
    const auth = c.get('auth');
    return c.json(
      authMeResponseSchema.parse({
        user_id: auth.userId,
        email: auth.email ?? null,
        role: auth.role,
      }),
    );
  });

  app.route('/api/sessions', createSessionsRouter({ db, storage: adapters.storage }));
  app.route(
    '/api',
    createDocumentsRouter({
      env,
      db,
      storage: adapters.storage,
      quota: adapters.quota,
      llm,
    }),
  );
  app.route('/api', createQuizRouter({ db, llm, quota: adapters.quota }));
  app.route(
    '/api',
    createMergeRouter({ env, db, storage: adapters.storage, llm, quota: adapters.quota }),
  );
  app.route('/api', createNodesRouter({ db }));
  app.route('/api/admin', createAdminRouter({ db, env }));

  app.get('/api/admin/ping', requireAdmin(), (c) => {
    return c.json({ ok: true });
  });

  return app;
}
