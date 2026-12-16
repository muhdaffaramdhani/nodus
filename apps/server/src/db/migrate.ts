import { parseEnv } from '../config/env.js';
import { runMigrations } from './index.js';

async function main() {
  const env = parseEnv();
  await runMigrations(env);
  console.log(`Migrasi database selesai (mode=${env.APP_MODE}).`);
}

main().catch((err: unknown) => {
  console.error('Migrasi database gagal:', err);
  process.exit(1);
});
