import { serve } from '@hono/node-server';
import { createAdapters } from './adapters/index.js';
import { createApp } from './app.js';
import { parseEnv } from './config/env.js';
import { createDatabase } from './db/index.js';
import { seedAdminAllowlist } from './repositories/index.js';

async function main() {
  const env = parseEnv();
  const db = await createDatabase(env);
  if (env.APP_MODE === 'hosted') {
    await seedAdminAllowlist(db.db, env.ADMIN_EMAILS);
  }
  const adapters = createAdapters(env, db.db);
  const app = createApp({ env, db, adapters });

  const hostname = env.APP_MODE === 'local' ? '127.0.0.1' : env.HOST;

  serve(
    {
      fetch: app.fetch,
      hostname,
      port: env.PORT,
    },
    (info) => {
      console.log(
        `Server Nodus berjalan di http://${hostname}:${info.port} (mode=${env.APP_MODE})`,
      );
    },
  );
}

main().catch((err: unknown) => {
  console.error('Gagal menjalankan server:', err);
  process.exit(1);
});
