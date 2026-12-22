import type { AccountUsageSummary, AdminUsageSummary } from '@nodus/shared';
import { and, asc, count, eq, gte, isNull, like, or, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { usageLog } from '../db/schema.js';
import { getQuotaDayBounds } from '../lib/quota-timezone.js';

function normalizeUsageAction(action: string): string {
  if (action.startsWith('doc_retry:')) {
    return 'doc_retry';
  }
  return action;
}

function isInternalQuotaAction(action: string): boolean {
  return action.startsWith('quota_') || action.startsWith('doc_retry:') || action === 'doc_retry';
}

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
  userIdToEmail?: ReadonlyMap<string, string>,
): Promise<AdminUsageSummary> {
  const { startOfDay } = getQuotaDayBounds(new Date(), timeZone);

  const [actionRows, todayRows, accountAllRows, accountTodayRows] = await Promise.all([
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
      .select({
        action: usageLog.action,
        count: count(),
      })
      .from(usageLog)
      .where(and(gte(usageLog.created_at, startOfDay), isNull(usageLog.refunded_at)))
      .groupBy(usageLog.action),
    db
      .select({
        user_id: usageLog.user_id,
        action: usageLog.action,
        count: count(),
        tokens_in: sql<number>`coalesce(sum(${usageLog.tokens_in}), 0)::int`,
        tokens_out: sql<number>`coalesce(sum(${usageLog.tokens_out}), 0)::int`,
      })
      .from(usageLog)
      .where(isNull(usageLog.refunded_at))
      .groupBy(usageLog.user_id, usageLog.action),
    db
      .select({
        user_id: usageLog.user_id,
        action: usageLog.action,
        count: count(),
      })
      .from(usageLog)
      .where(and(gte(usageLog.created_at, startOfDay), isNull(usageLog.refunded_at)))
      .groupBy(usageLog.user_id, usageLog.action),
  ]);

  let totalRequests = 0;
  let totalTokensIn = 0;
  let totalTokensOut = 0;

  const actionMap = new Map<
    string,
    { action: string; count: number; tokens_in: number; tokens_out: number }
  >();

  for (const row of actionRows) {
    const normalizedAction = normalizeUsageAction(row.action);
    const reqCount = Number(row.count);
    const tokensIn = Number(row.tokens_in);
    const tokensOut = Number(row.tokens_out);

    if (!isInternalQuotaAction(normalizedAction)) {
      totalRequests += reqCount;
    }
    totalTokensIn += tokensIn;
    totalTokensOut += tokensOut;

    const existing = actionMap.get(normalizedAction);
    if (existing) {
      existing.count += reqCount;
      existing.tokens_in += tokensIn;
      existing.tokens_out += tokensOut;
    } else {
      actionMap.set(normalizedAction, {
        action: normalizedAction,
        count: reqCount,
        tokens_in: tokensIn,
        tokens_out: tokensOut,
      });
    }
  }

  let todayRequests = 0;
  for (const row of todayRows) {
    if (!isInternalQuotaAction(row.action)) {
      todayRequests += Number(row.count);
    }
  }

  const accountMap = new Map<string, AccountUsageSummary>();
  const getOrCreateAccount = (userId: string): AccountUsageSummary => {
    const existing = accountMap.get(userId);
    if (existing) {
      return existing;
    }
    const email = userIdToEmail?.get(userId) ?? (userId === 'local' ? 'local' : userId);
    const created: AccountUsageSummary = {
      email,
      user_id: userId,
      today_upload_used: 0,
      today_quiz_used: 0,
      today_llm_calls: 0,
      total_llm_calls: 0,
      total_tokens_in: 0,
      total_tokens_out: 0,
    };
    accountMap.set(userId, created);
    return created;
  };

  for (const row of accountAllRows) {
    const acc = getOrCreateAccount(row.user_id);
    const reqCount = Number(row.count);
    if (!isInternalQuotaAction(row.action)) {
      acc.total_llm_calls += reqCount;
    }
    acc.total_tokens_in += Number(row.tokens_in);
    acc.total_tokens_out += Number(row.tokens_out);
  }

  for (const row of accountTodayRows) {
    const acc = getOrCreateAccount(row.user_id);
    const reqCount = Number(row.count);
    if (row.action === 'quota_upload') {
      acc.today_upload_used += reqCount;
    } else if (row.action === 'quota_quiz') {
      acc.today_quiz_used += reqCount;
    } else if (!isInternalQuotaAction(row.action)) {
      acc.today_llm_calls += reqCount;
    }
  }

  const byAction = Array.from(actionMap.values()).sort((a, b) => a.action.localeCompare(b.action));
  const byAccount = Array.from(accountMap.values()).sort((a, b) => a.email.localeCompare(b.email));

  return {
    timezone: timeZone,
    total_requests: totalRequests,
    today_requests: todayRequests,
    total_tokens_in: totalTokensIn,
    total_tokens_out: totalTokensOut,
    by_action: byAction,
    by_account: byAccount,
  };
}

export async function resetDailyQuota(
  db: AppDatabase,
  timeZone = 'Asia/Jakarta',
  options: { scope: 'all' } | { scope: 'user'; userId: string },
  now = new Date(),
): Promise<number> {
  const { startOfDay } = getQuotaDayBounds(now, timeZone);

  const conditions = [
    gte(usageLog.created_at, startOfDay),
    isNull(usageLog.refunded_at),
    or(
      eq(usageLog.action, 'quota_upload'),
      eq(usageLog.action, 'quota_quiz'),
      like(usageLog.action, 'doc_retry:%'),
    ),
  ];

  if (options.scope === 'user') {
    conditions.push(eq(usageLog.user_id, options.userId));
  }

  const updated = await db
    .update(usageLog)
    .set({ refunded_at: now })
    .where(and(...conditions))
    .returning();

  return updated.length;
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
