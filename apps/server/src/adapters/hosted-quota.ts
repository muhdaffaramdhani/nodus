import { randomUUID } from 'node:crypto';
import { and, count, eq, gte, isNull } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { allowlist, usageLog } from '../db/schema.js';
import { formatQuotaResetTime, getQuotaDayBounds } from '../lib/quota-timezone.js';
import { normalizeEmail } from '../repositories/allowlist-repository.js';
import type { DailyQuotaSummary } from '@nodus/shared';
import type { QuotaAction, QuotaCheckResult, QuotaPolicy } from './types.js';

export interface HostedQuotaPolicyOptions {
  db: AppDatabase;
  timeZone: string;
  maxDocumentRetriesPerDay: number;
  nowFn?: () => Date;
}

const QUOTA_USAGE_ACTION: Record<QuotaAction, string> = {
  upload: 'quota_upload',
  quiz: 'quota_quiz',
};

const QUOTA_ACTION_LABEL: Record<QuotaAction, string> = {
  upload: 'unggah dokumen',
  quiz: 'pembuatan kuis',
};

export class HostedQuotaPolicy implements QuotaPolicy {
  private readonly db: AppDatabase;
  private readonly timeZone: string;
  private readonly maxDocumentRetriesPerDay: number;
  private readonly nowFn: () => Date;

  constructor({
    db,
    timeZone,
    maxDocumentRetriesPerDay,
    nowFn = () => new Date(),
  }: HostedQuotaPolicyOptions) {
    this.db = db;
    this.timeZone = timeZone;
    this.maxDocumentRetriesPerDay = maxDocumentRetriesPerDay;
    this.nowFn = nowFn;
  }

  async checkAndConsume(
    userId: string,
    action: QuotaAction,
    email?: string,
  ): Promise<QuotaCheckResult> {
    return this.reserveQuotaInternal(userId, action, email);
  }

  async reserveUploadQuota(userId: string, email?: string): Promise<QuotaCheckResult> {
    return this.reserveQuotaInternal(userId, 'upload', email);
  }

  private async reserveQuotaInternal(
    userId: string,
    action: QuotaAction,
    email?: string,
  ): Promise<QuotaCheckResult> {
    const normalizedEmail = email ? normalizeEmail(email) : '';
    if (!normalizedEmail) {
      return {
        allowed: false,
        remaining: 0,
        reason: 'Identitas akun tidak ditemukan untuk pemeriksaan kuota.',
      };
    }

    const now = this.nowFn();
    const { startOfDay, nextReset } = getQuotaDayBounds(now, this.timeZone);
    const usageAction = QUOTA_USAGE_ACTION[action];
    const label = QUOTA_ACTION_LABEL[action];

    return this.db.transaction(async (tx) => {
      const rows = await tx
        .select()
        .from(allowlist)
        .where(eq(allowlist.email, normalizedEmail))
        .for('update')
        .limit(1);

      const entry = rows[0];
      if (!entry || !entry.active) {
        return {
          allowed: false,
          remaining: 0,
          reason: 'Akun Anda tidak aktif dalam daftar akses.',
        };
      }

      const limit = action === 'upload' ? entry.daily_upload_quota : entry.daily_quiz_quota;

      const countRows = await tx
        .select({ total: count() })
        .from(usageLog)
        .where(
          and(
            eq(usageLog.user_id, userId),
            eq(usageLog.action, usageAction),
            gte(usageLog.created_at, startOfDay),
            isNull(usageLog.refunded_at),
          ),
        );

      const used = Number(countRows[0]?.total ?? 0);
      if (used >= limit) {
        return {
          allowed: false,
          remaining: 0,
          reason: `Kuota harian ${label} Anda sudah habis (tersisa 0 dari ${limit}). Kuota direset pada ${formatQuotaResetTime(nextReset, this.timeZone)}.`,
        };
      }

      const usageLogId = randomUUID();
      await tx.insert(usageLog).values({
        id: usageLogId,
        user_id: userId,
        action: usageAction,
        tokens_in: 0,
        tokens_out: 0,
        created_at: now,
      });

      return {
        allowed: true,
        remaining: Math.max(0, limit - used - 1),
        usageLogId,
      };
    });
  }

  async checkDocumentProcessRetry(
    userId: string,
    documentId: string,
    isRetry: boolean,
    email?: string,
  ): Promise<QuotaCheckResult> {
    const normalizedEmail = email ? normalizeEmail(email) : '';
    const now = this.nowFn();
    const { startOfDay, nextReset } = getQuotaDayBounds(now, this.timeZone);
    const retryAction = `doc_retry:${documentId}`;

    return this.db.transaction(async (tx) => {
      if (normalizedEmail) {
        const rows = await tx
          .select()
          .from(allowlist)
          .where(eq(allowlist.email, normalizedEmail))
          .for('update')
          .limit(1);

        const entry = rows[0];
        if (!entry || !entry.active) {
          return {
            allowed: false,
            remaining: 0,
            reason: 'Akun Anda tidak aktif dalam daftar akses.',
          };
        }
      }

      if (!isRetry) {
        return { allowed: true };
      }

      const countRows = await tx
        .select({ total: count() })
        .from(usageLog)
        .where(
          and(
            eq(usageLog.user_id, userId),
            eq(usageLog.action, retryAction),
            gte(usageLog.created_at, startOfDay),
            isNull(usageLog.refunded_at),
          ),
        );

      const usedRetries = Number(countRows[0]?.total ?? 0);
      if (usedRetries >= this.maxDocumentRetriesPerDay) {
        return {
          allowed: false,
          remaining: 0,
          reason: `Batas percobaan ulang dokumen gagal hari ini (${this.maxDocumentRetriesPerDay}x) telah tercapai. Dapat dicoba lagi setelah ${formatQuotaResetTime(nextReset, this.timeZone)}.`,
        };
      }

      await tx.insert(usageLog).values({
        id: randomUUID(),
        user_id: userId,
        action: retryAction,
        tokens_in: 0,
        tokens_out: 0,
        created_at: now,
      });

      return {
        allowed: true,
        remaining: Math.max(0, this.maxDocumentRetriesPerDay - usedRetries - 1),
      };
    });
  }

  async getDailyQuotaSummary(userId: string, email?: string): Promise<DailyQuotaSummary> {
    const now = this.nowFn();
    const { startOfDay, nextReset } = getQuotaDayBounds(now, this.timeZone);
    const normalizedEmail = email ? normalizeEmail(email) : '';

    if (!normalizedEmail) {
      return {
        unlimited: false,
        timeZone: this.timeZone,
        resetAt: nextReset.toISOString(),
        upload: { used: 0, limit: 0, remaining: 0 },
        quiz: { used: 0, limit: 0, remaining: 0 },
      };
    }

    const [allowlistRows, uploadRows, quizRows] = await Promise.all([
      this.db.select().from(allowlist).where(eq(allowlist.email, normalizedEmail)).limit(1),
      this.db
        .select({ total: count() })
        .from(usageLog)
        .where(
          and(
            eq(usageLog.user_id, userId),
            eq(usageLog.action, QUOTA_USAGE_ACTION.upload),
            gte(usageLog.created_at, startOfDay),
            isNull(usageLog.refunded_at),
          ),
        ),
      this.db
        .select({ total: count() })
        .from(usageLog)
        .where(
          and(
            eq(usageLog.user_id, userId),
            eq(usageLog.action, QUOTA_USAGE_ACTION.quiz),
            gte(usageLog.created_at, startOfDay),
            isNull(usageLog.refunded_at),
          ),
        ),
    ]);

    const entry = allowlistRows[0];
    const uploadLimit = entry?.active ? entry.daily_upload_quota : 0;
    const quizLimit = entry?.active ? entry.daily_quiz_quota : 0;
    const uploadUsed = Number(uploadRows[0]?.total ?? 0);
    const quizUsed = Number(quizRows[0]?.total ?? 0);

    return {
      unlimited: false,
      timeZone: this.timeZone,
      resetAt: nextReset.toISOString(),
      upload: {
        used: uploadUsed,
        limit: uploadLimit,
        remaining: Math.max(0, uploadLimit - uploadUsed),
      },
      quiz: {
        used: quizUsed,
        limit: quizLimit,
        remaining: Math.max(0, quizLimit - quizUsed),
      },
    };
  }
}
