import { Hono } from 'hono';
import { createAdapters, type ModeAdapters } from './adapters/index.js';
import type { AppEnv } from './config/env.js';
import type { DatabaseContext } from './db/index.js';
import { authMiddleware, requireAdmin, type AppVariables } from './middleware/auth.js';
import { getSessionById, listSessions } from './repositories/index.js';

export interface AppDependencies {
  env: AppEnv;
  db: DatabaseContext;
  adapters?: ModeAdapters;
}

export function createApp({ env, db, adapters = createAdapters(env) }: AppDependencies) {
  const app = new Hono<{ Variables: AppVariables }>();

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

  app.get('/api/sessions', async (c) => {
    const { userId } = c.get('auth');
    const items = await listSessions(userId, db.db);
    return c.json({ sessions: items });
  });

  app.get('/api/sessions/:sessionId', async (c) => {
    const { userId } = c.get('auth');
    const session = await getSessionById(userId, db.db, c.req.param('sessionId'));
    if (!session) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }
    return c.json({ session });
  });

  app.get('/api/admin/ping', requireAdmin(), (c) => {
    return c.json({ ok: true });
  });

  return app;
}
