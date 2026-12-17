import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import type { PgliteDatabase } from 'drizzle-orm/pglite';
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator';
import { describe, expect, it } from 'vitest';
import { parseEnv } from '../config/env.js';
import { createDatabase, DEFAULT_MIGRATIONS_DIR } from '../db/index.js';
import type * as schema from '../db/schema.js';

const EXPECTED_RLS_TABLES = [
  'allowlist',
  'attempts',
  'deleted_subtrees',
  'documents',
  'editor_op_receipts',
  'links',
  'merge_drafts',
  'node_sources',
  'nodes',
  'pending_uploads',
  'questions',
  'quizzes',
  'sessions',
  'usage_log',
] as const;

describe('RLS migration & idempotency (Task 6.1)', () => {
  it('mengaktifkan RLS pada seluruh 13 tabel tanpa policy permisif dan idempoten saat dijalankan ulang', async () => {
    const env = parseEnv({ APP_MODE: 'local' });
    const dbCtx = await createDatabase(env, { pgliteDataDir: ':memory:' });

    try {
      // Jalankan migratePglite kedua kalinya untuk menguji idempotensi migrasi
      await migratePglite(dbCtx.db as PgliteDatabase<typeof schema>, {
        migrationsFolder: DEFAULT_MIGRATIONS_DIR,
      });

      const rlsResult = await dbCtx.db.execute<{ relname: string; relrowsecurity: boolean }>(sql`
          SELECT c.relname, c.relrowsecurity
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public'
            AND c.relkind = 'r'
            AND c.relname <> '__drizzle_migrations'
          ORDER BY c.relname
        `);

      const rlsRows = (
        rlsResult as unknown as { rows: Array<{ relname: string; relrowsecurity: boolean }> }
      ).rows;
      expect(rlsRows.map((r) => r.relname)).toEqual([...EXPECTED_RLS_TABLES]);
      for (const row of rlsRows) {
        expect(row.relrowsecurity).toBe(true);
      }

      const policyResult = await dbCtx.db.execute<{ policyname: string }>(sql`
          SELECT policyname
          FROM pg_policies
          WHERE schemaname = 'public'
        `);
      const policyRows = (policyResult as unknown as { rows: Array<{ policyname: string }> }).rows;
      expect(policyRows).toHaveLength(0);

      // Pastikan isi SQL migrasi 0009 itu sendiri juga aman jika dijalankan ulang langsung
      const sqlFile = path.join(DEFAULT_MIGRATIONS_DIR, '0009_enable_rls_deny_all.sql');
      const rawSql = await readFile(sqlFile, 'utf8');
      const statements = rawSql
        .split('--> statement-breakpoint')
        .map((s) => s.trim())
        .filter(Boolean);
      for (const stmt of statements) {
        await dbCtx.db.execute(sql.raw(stmt));
      }
    } finally {
      await dbCtx.close();
    }
  }, 30_000);
});
