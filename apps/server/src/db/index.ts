import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { sql } from 'drizzle-orm';
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { Pool, type PoolConfig } from 'pg';
import type { AppEnv } from '../config/env.js';
import * as schema from './schema.js';

export type AppDatabase = PgliteDatabase<typeof schema> | NodePgDatabase<typeof schema>;

export interface DatabaseContext {
  db: AppDatabase;
  checkHealth: () => Promise<boolean>;
  close: () => Promise<void>;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_MIGRATIONS_DIR = path.resolve(__dirname, '../../drizzle');

export interface CreateDatabaseOptions {
  /** Khusus untuk pengujian: gunakan ':memory:' agar tidak menulis ke disk. */
  pgliteDataDir?: string;
  migrationsFolder?: string;
}

function buildPgPoolConfig(
  connectionString: string | undefined,
  maxConnections: number,
): PoolConfig {
  if (!connectionString) {
    throw new Error('DATABASE_URL wajib diisi saat APP_MODE=hosted.');
  }
  let isRemote = true;
  let sslDisabled = false;
  let strictSsl = false;
  try {
    const parsed = new URL(connectionString);
    isRemote = parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1';
    const sslmode = parsed.searchParams.get('sslmode');
    sslDisabled = sslmode === 'disable';
    strictSsl = sslmode === 'verify-full' || sslmode === 'verify-ca';
  } catch {
    // Biarkan pg menangani string koneksi non-standar
  }

  return {
    connectionString,
    max: maxConnections,
    ...(isRemote && !sslDisabled && !strictSsl ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

export async function createDatabase(
  env: AppEnv,
  options: CreateDatabaseOptions = {},
): Promise<DatabaseContext> {
  const migrationsFolder = options.migrationsFolder ?? DEFAULT_MIGRATIONS_DIR;

  if (env.APP_MODE === 'local') {
    const dataDir = options.pgliteDataDir ?? path.resolve(env.LOCAL_DATA_DIR, 'pgdata');
    if (dataDir !== ':memory:' && !dataDir.startsWith('memory://')) {
      mkdirSync(dataDir, { recursive: true });
    }

    const client = new PGlite(dataDir === ':memory:' ? undefined : dataDir);
    const db = drizzlePglite(client, { schema });

    // Auto-migrate hanya dijalankan di mode local saat startup
    await migratePglite(db, { migrationsFolder });

    return {
      db,
      checkHealth: async () => {
        await db.execute(sql`SELECT 1`);
        return true;
      },
      close: async () => {
        await client.close();
      },
    };
  }

  const pool = new Pool(buildPgPoolConfig(env.DATABASE_URL, 5));
  const db = drizzlePg(pool, { schema });

  return {
    db,
    checkHealth: async () => {
      await db.execute(sql`SELECT 1`);
      return true;
    },
    close: async () => {
      await pool.end();
    },
  };
}

export async function runMigrations(
  env: AppEnv,
  migrationsFolder: string = DEFAULT_MIGRATIONS_DIR,
): Promise<void> {
  if (env.APP_MODE === 'local') {
    const ctx = await createDatabase(env, { migrationsFolder });
    await ctx.close();
    return;
  }

  const pool = new Pool(buildPgPoolConfig(env.DATABASE_URL, 1));
  const db = drizzlePg(pool, { schema });
  try {
    await migratePg(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}
