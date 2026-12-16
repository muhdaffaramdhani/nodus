import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { parseEnv } from '../config/env.js';
import { createDatabase, type DatabaseContext } from '../db/index.js';

describe('server env, db migrations, and /health', () => {
  const localEnv = parseEnv({ APP_MODE: 'local' });
  let dbCtx: DatabaseContext;

  beforeAll(async () => {
    dbCtx = await createDatabase(localEnv, { pgliteDataDir: ':memory:' });
  });

  afterAll(async () => {
    await dbCtx.close();
  });

  it('validates env defaults for local mode and requires DATABASE_URL in hosted mode', () => {
    expect(localEnv.APP_MODE).toBe('local');
    expect(localEnv.HOST).toBe('127.0.0.1');
    expect(localEnv.PORT).toBe(3001);

    expect(() => parseEnv({ APP_MODE: 'hosted' })).toThrow();

    const hostedEnv = parseEnv({
      APP_MODE: 'hosted',
      DATABASE_URL: 'postgres://user:pass@localhost:5432/nodus',
    });
    expect(hostedEnv.APP_MODE).toBe('hosted');
  });

  it('creates all tables via PGlite migrations with user_id on user data tables', async () => {
    const tablesResult = await dbCtx.db.execute(sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
    `);

    const tableNames = new Set(
      tablesResult.rows.map((r) => String((r as { table_name: string }).table_name)),
    );

    const expectedTables = [
      'allowlist',
      'usage_log',
      'sessions',
      'documents',
      'nodes',
      'links',
      'questions',
      'attempts',
      'merge_drafts',
    ];

    for (const table of expectedTables) {
      expect(tableNames.has(table)).toBe(true);
    }

    const userTables = expectedTables.filter((t) => t !== 'allowlist');
    const columnsResult = await dbCtx.db.execute(sql`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public' AND column_name = 'user_id'
    `);

    const tablesWithUserId = new Set(
      columnsResult.rows.map((r) => String((r as { table_name: string }).table_name)),
    );

    for (const table of userTables) {
      expect(tablesWithUserId.has(table)).toBe(true);
    }
  });

  it('returns 200 OK on GET /health when DB is connected', async () => {
    const app = createApp({ env: localEnv, db: dbCtx });
    const res = await app.request('/health');
    expect(res.status).toBe(200);

    const body = (await res.json()) as { ok: boolean; mode: string; db: string };
    expect(body).toEqual({
      ok: true,
      mode: 'local',
      db: 'connected',
    });
  });

  it('returns 503 on GET /health when DB healthcheck fails', async () => {
    const brokenDb: DatabaseContext = {
      db: dbCtx.db,
      checkHealth: async () => {
        throw new Error('DB down');
      },
      close: async () => {},
    };
    const app = createApp({ env: localEnv, db: brokenDb });
    const res = await app.request('/health');
    expect(res.status).toBe(503);
  });
});
