import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { createAdapters, type ModeAdapters } from './adapters/index.js';
import type { AppEnv } from './config/env.js';
import type { DatabaseContext } from './db/index.js';
import { createLlmService, type LlmService } from './llm/index.js';
import { authMiddleware, requireAdmin, type AppVariables } from './middleware/auth.js';
import { createDocumentsRouter } from './routes/documents.js';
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
  adapters = createAdapters(env),
  llm = createLlmService(env),
}: AppDependencies) {
  const app = new Hono<{ Variables: AppVariables }>();

  app.use('/api/*', cors({ origin: env.CORS_ORIGIN }));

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

  app.use('/api/*', authMiddleware(adapters.auth));

  app.get('/api/me', (c) => {
    const auth = c.get('auth');
    return c.json({ user_id: auth.userId, role: auth.role });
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
  app.route('/api', createMergeRouter({ env, db, storage: adapters.storage, llm }));
  app.route('/api', createNodesRouter({ db }));

  app.get('/api/admin/ping', requireAdmin(), (c) => {
    return c.json({ ok: true });
  });

  return app;
}
