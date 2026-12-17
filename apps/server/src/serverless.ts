import { createAdapters } from './adapters/index.js';
import { createApp } from './app.js';
import { parseEnv } from './config/env.js';
import { createDatabase } from './db/index.js';

type HonoApp = ReturnType<typeof createApp>;

let cachedAppPromise: Promise<HonoApp> | null = null;

async function initServerlessApp(): Promise<HonoApp> {
  const env = parseEnv();
  const db = await createDatabase(env);
  const adapters = createAdapters(env, db.db);
  return createApp({ env, db, adapters });
}

export async function getServerlessApp(): Promise<HonoApp> {
  if (!cachedAppPromise) {
    cachedAppPromise = initServerlessApp().catch((err: unknown) => {
      cachedAppPromise = null;
      throw err;
    });
  }
  return cachedAppPromise;
}

export async function handleServerlessRequest(request: Request): Promise<Response> {
  const app = await getServerlessApp();
  return app.fetch(request);
}
