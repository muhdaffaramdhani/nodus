import { parseEnv } from '../config/env.js';
import { createDatabase } from './index.js';
import { seedAdminAllowlistManual } from '../repositories/allowlist-repository.js';

async function main() {
  const env = parseEnv();
  const db = await createDatabase(env);
  try {
    const result = await seedAdminAllowlistManual(db.db, env.ADMIN_EMAILS);
    console.log(
      `Seed admin selesai (mode=${env.APP_MODE}): ${result.added} ditambahkan, ${result.skipped} dilewati (total=${result.total}).`,
    );
  } finally {
    await db.close();
  }
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Seed admin gagal: ${message}`);
  process.exit(1);
});
