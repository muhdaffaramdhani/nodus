import type { AdminUsageSummary } from '@nodus/shared';
import { and, asc, count, eq, gte, isNull, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { usageLog } from '../db/schema.js';
import { getQuotaDayBounds } from '../lib/quota-timezone.js';

export interface LogUsageInput {
  id: string;
  action: string;
  tokens_in: number;
  tokens_out: number;
}

export async function logUsage(
  userId: string,
  db: AppDatabase,
  input: LogUsageInput,
): Promise<void> {
  await db.insert(usageLog).values({
    id: input.id,
    user_id: userId,
    action: input.action,
    tokens_in: input.tokens_in,
    tokens_out: input.tokens_out,
  });
}

export async function getUsageSummary(
  db: AppDatabase,
  timeZone = 'Asia/Jakarta',
): Promise<AdminUsageSummary> {
  const { startOfDay } = getQuotaDayBounds(new Date(), timeZone);

  const [actionRows, todayRows] = await Promise.all([
    db
      .select({
        action: usageLog.action,
        count: count(),
        tokens_in: sql<number>`coalesce(sum(${usageLog.tokens_in}), 0)::int`,
        tokens_out: sql<number>`coalesce(sum(${usageLog.tokens_out}), 0)::int`,
      })
      .from(usageLog)
      .where(isNull(usageLog.refunded_at))
      .groupBy(usageLog.action)
      .orderBy(asc(usageLog.action)),
    db
      .select({ today_requests: count() })
      .from(usageLog)
      .where(and(gte(usageLog.created_at, startOfDay), isNull(usageLog.refunded_at))),
  ]);

  let totalRequests = 0;
  let totalTokensIn = 0;
  let totalTokensOut = 0;

  const byAction = actionRows.map((row) => {
    const reqCount = Number(row.count);
    const tokensIn = Number(row.tokens_in);
    const tokensOut = Number(row.tokens_out);
    totalRequests += reqCount;
    totalTokensIn += tokensIn;
    totalTokensOut += tokensOut;
    return {
      action: row.action,
      count: reqCount,
      tokens_in: tokensIn,
      tokens_out: tokensOut,
    };
  });

  return {
    timezone: timeZone,
    total_requests: totalRequests,
    today_requests: Number(todayRows[0]?.today_requests ?? 0),
    total_tokens_in: totalTokensIn,
    total_tokens_out: totalTokensOut,
    by_action: byAction,
  };
}

/**
 * Menandai baris reservasi kuota di usage_log sebagai dikembalikan (refunded)
 * secara atomik tanpa menghapus barisnya agar riwayat token tetap utuh.
 */
export async function refundUsageReservation(
  db: AppDatabase,
  usageLogId: string,
  now = new Date(),
): Promise<boolean> {
  const updated = await db
    .update(usageLog)
    .set({ refunded_at: now })
    .where(and(eq(usageLog.id, usageLogId), isNull(usageLog.refunded_at)))
    .returning();
  return updated.length > 0;
}
