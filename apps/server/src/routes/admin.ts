import {
  adminUsageSummarySchema,
  allowlistEntrySchema,
  allowlistListResponseSchema,
  createAllowlistEntrySchema,
  resetQuotaRequestSchema,
  resetQuotaResponseSchema,
  updateAllowlistEntrySchema,
} from '@nodus/shared';
import { Hono } from 'hono';
import type { AppEnv } from '../config/env.js';
import type { DatabaseContext } from '../db/index.js';
import { fetchSupabaseAdminUserMaps } from '../lib/supabase-admin-users.js';
import { requireAdmin, type AppVariables } from '../middleware/auth.js';
import {
  AllowlistError,
  createAllowlistEntry,
  deleteAllowlistEntrySafe,
  getAllowlistByEmail,
  getUsageSummary,
  listAllowlistEntries,
  normalizeEmail,
  resetDailyQuota,
  updateAllowlistEntrySafe,
} from '../repositories/index.js';

export interface AdminRouterDeps {
  db: DatabaseContext;
  env: AppEnv;
}

export function createAdminRouter({ db, env }: AdminRouterDeps) {
  const router = new Hono<{ Variables: AppVariables }>();

  router.use('*', requireAdmin());

  router.get('/allowlist', async (c) => {
    const entries = await listAllowlistEntries(db.db);
    return c.json(allowlistListResponseSchema.parse({ entries }));
  });

  router.post('/allowlist', async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Payload JSON tidak valid' }, 400);
    }

    const parsed = createAllowlistEntrySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Data tidak valid' }, 400);
    }

    try {
      const entry = await createAllowlistEntry(db.db, parsed.data);
      return c.json({ entry: allowlistEntrySchema.parse(entry) }, 201);
    } catch (error) {
      if (error instanceof AllowlistError) {
        return c.json({ error: error.message }, error.status);
      }
      throw error;
    }
  });

  router.patch('/allowlist/:email', async (c) => {
    const targetEmail = decodeURIComponent(c.req.param('email'));
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Payload JSON tidak valid' }, 400);
    }

    const parsed = updateAllowlistEntrySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Data tidak valid' }, 400);
    }

    try {
      const { email: actorEmail } = c.get('auth');
      const entry = await updateAllowlistEntrySafe(db.db, targetEmail, parsed.data, actorEmail);
      return c.json({ entry: allowlistEntrySchema.parse(entry) });
    } catch (error) {
      if (error instanceof AllowlistError) {
        return c.json({ error: error.message }, error.status);
      }
      throw error;
    }
  });

  router.delete('/allowlist/:email', async (c) => {
    const targetEmail = decodeURIComponent(c.req.param('email'));
    try {
      const { email: actorEmail } = c.get('auth');
      await deleteAllowlistEntrySafe(db.db, targetEmail, actorEmail);
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof AllowlistError) {
        return c.json({ error: error.message }, error.status);
      }
      throw error;
    }
  });

  router.get('/usage', async (c) => {
    const { userIdToEmail } = await fetchSupabaseAdminUserMaps(env);
    const summary = await getUsageSummary(db.db, env.QUOTA_TIMEZONE, userIdToEmail);
    return c.json(adminUsageSummarySchema.parse(summary));
  });

  router.post('/quota/reset', async (c) => {
    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Payload JSON tidak valid' }, 400);
    }

    const parsed = resetQuotaRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Data tidak valid' }, 400);
    }

    if (parsed.data.scope === 'all') {
      const resetCount = await resetDailyQuota(db.db, env.QUOTA_TIMEZONE, { scope: 'all' });
      return c.json(
        resetQuotaResponseSchema.parse({
          reset_count: resetCount,
          scope: 'all',
          email: null,
        }),
      );
    }

    const targetEmail = normalizeEmail(parsed.data.email ?? '');
    const entry = await getAllowlistByEmail(db.db, targetEmail);
    if (!entry) {
      return c.json({ error: 'Email tidak ditemukan di allowlist.' }, 404);
    }

    let userId: string | undefined;
    if (env.APP_MODE === 'local') {
      userId = 'local';
    } else {
      const { emailToUserId } = await fetchSupabaseAdminUserMaps(env);
      userId = emailToUserId.get(targetEmail);
    }

    if (!userId) {
      return c.json(
        resetQuotaResponseSchema.parse({
          reset_count: 0,
          scope: 'user',
          email: targetEmail,
        }),
      );
    }

    const resetCount = await resetDailyQuota(db.db, env.QUOTA_TIMEZONE, {
      scope: 'user',
      userId,
    });
    return c.json(
      resetQuotaResponseSchema.parse({
        reset_count: resetCount,
        scope: 'user',
        email: targetEmail,
      }),
    );
  });

  return router;
}
