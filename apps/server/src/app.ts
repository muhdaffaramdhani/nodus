import { Hono } from 'hono';
import type { AppEnv } from './config/env.js';
import type { DatabaseContext } from './db/index.js';

export interface AppDependencies {
  env: AppEnv;
  db: DatabaseContext;
}

export function createApp({ env, db }: AppDependencies) {
  const app = new Hono();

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

  return app;
}
