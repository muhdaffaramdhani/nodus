import type { Context, MiddlewareHandler } from 'hono';

export interface RateLimiterOptions {
  enabled: boolean;
  windowSeconds: number;
  maxRequests: number;
  maxEntries?: number;
  keyFn: (c: Context) => string;
  nowFn?: () => number;
}

interface BucketEntry {
  count: number;
  resetAtMs: number;
}

/**
 * Mengambil IP klien dari sumber yang tepercaya:
 * - Di Vercel (VERCEL=1): header x-vercel-forwarded-for / x-real-ip yang di-overwrite platform.
 * - Di lingkungan Node lokal: alamat soket koneksi langsung (mengabaikan X-Forwarded-For klien).
 */
export function resolveClientIp(c: Context, isVercel = process.env.VERCEL === '1'): string {
  if (isVercel) {
    const vercelForwarded = c.req.header('x-vercel-forwarded-for');
    if (vercelForwarded) {
      const first = vercelForwarded.split(',')[0]?.trim();
      if (first) {
        return first;
      }
    }
    const realIp = c.req.header('x-real-ip')?.trim();
    if (realIp) {
      return realIp;
    }
  }

  const incoming = (c.env as { incoming?: { socket?: { remoteAddress?: string } } } | undefined)
    ?.incoming;
  const socketIp = incoming?.socket?.remoteAddress?.trim();
  return socketIp && socketIp.length > 0 ? socketIp : 'local-socket';
}

export function createRateLimitMiddleware(options: RateLimiterOptions): MiddlewareHandler {
  const {
    enabled,
    windowSeconds,
    maxRequests,
    maxEntries = 10_000,
    keyFn,
    nowFn = () => Date.now(),
  } = options;

  const buckets = new Map<string, BucketEntry>();
  const windowMs = windowSeconds * 1000;

  const sweepExpired = (now: number) => {
    for (const [k, entry] of buckets) {
      if (entry.resetAtMs <= now) {
        buckets.delete(k);
      }
    }
  };

  return async (c, next) => {
    if (!enabled) {
      await next();
      return;
    }

    const now = nowFn();
    const key = keyFn(c);
    const existing = buckets.get(key);

    if (existing && existing.resetAtMs > now) {
      if (existing.count >= maxRequests) {
        const retryAfter = Math.max(1, Math.ceil((existing.resetAtMs - now) / 1000));
        c.header('Retry-After', String(retryAfter));
        return c.json(
          { error: `Terlalu banyak permintaan. Silakan coba lagi dalam ${retryAfter} detik.` },
          429,
        );
      }
      existing.count += 1;
      await next();
      return;
    }

    if (existing) {
      buckets.delete(key);
    }

    if (buckets.size >= maxEntries) {
      sweepExpired(now);
      while (buckets.size >= maxEntries) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey === undefined) {
          break;
        }
        buckets.delete(oldestKey);
      }
    }

    buckets.set(key, {
      count: 1,
      resetAtMs: now + windowMs,
    });

    await next();
  };
}
