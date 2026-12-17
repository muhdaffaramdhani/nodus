import { createHash, timingSafeEqual } from 'node:crypto';
import { Hono } from 'hono';
import type { StorageProvider } from '../adapters/types.js';
import type { AppEnv } from '../config/env.js';
import type { DatabaseContext } from '../db/index.js';
import { cleanupExpiredPendingUploads } from '../repositories/index.js';

export interface InternalRouterDeps {
  env: AppEnv;
  db: DatabaseContext;
  storage: StorageProvider;
}

function isBearerSecretValid(authHeader: string | undefined, expectedSecret: string): boolean {
  if (!authHeader) {
    return false;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim());
  if (!match?.[1]) {
    return false;
  }

  // Bandingkan digest SHA-256 dengan timingSafeEqual agar panjang berbeda tidak membocorkan info
  const providedDigest = createHash('sha256').update(match[1], 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expectedSecret, 'utf8').digest();
  return timingSafeEqual(providedDigest, expectedDigest);
}

export function createInternalRouter({ env, db, storage }: InternalRouterDeps) {
  const router = new Hono();

  router.get('/cleanup-uploads', async (c) => {
    if (env.APP_MODE === 'local') {
      return c.json({ error: 'Tidak ditemukan' }, 404);
    }

    if (!env.CRON_SECRET) {
      return c.json({ error: 'Layanan pembersihan belum dikonfigurasi' }, 503);
    }

    const authHeader = c.req.header('authorization');
    if (!isBearerSecretValid(authHeader, env.CRON_SECRET)) {
      return c.json({ error: 'Tidak terotorisasi' }, 401);
    }

    const result = await cleanupExpiredPendingUploads({
      db: db.db,
      storage,
      limit: 50,
    });

    return c.json({
      ok: true,
      expired_count: result.expiredCount,
      deleted_objects: result.deletedObjects,
    });
  });

  return router;
}
