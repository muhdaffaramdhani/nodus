import { z } from 'zod';

export const MAX_DAILY_QUOTA = 10_000;

export const allowlistRoleSchema = z.enum(['user', 'admin']);
export type AllowlistRole = z.infer<typeof allowlistRoleSchema>;

export const allowlistEntrySchema = z.object({
  email: z.string().email(),
  role: allowlistRoleSchema,
  daily_upload_quota: z.number().int().min(0).max(MAX_DAILY_QUOTA),
  daily_quiz_quota: z.number().int().min(0).max(MAX_DAILY_QUOTA),
  active: z.boolean(),
});
export type AllowlistEntry = z.infer<typeof allowlistEntrySchema>;

export const allowlistListResponseSchema = z.object({
  entries: z.array(allowlistEntrySchema),
});
export type AllowlistListResponse = z.infer<typeof allowlistListResponseSchema>;

export const createAllowlistEntrySchema = z.object({
  email: z.string().trim().toLowerCase().email('Format email tidak valid'),
  role: allowlistRoleSchema.default('user'),
  daily_upload_quota: z
    .number()
    .int('Kuota unggah harus bilangan bulat')
    .min(0, 'Kuota unggah minimal 0')
    .max(MAX_DAILY_QUOTA, `Kuota unggah maksimal ${MAX_DAILY_QUOTA}`)
    .default(10),
  daily_quiz_quota: z
    .number()
    .int('Kuota kuis harus bilangan bulat')
    .min(0, 'Kuota kuis minimal 0')
    .max(MAX_DAILY_QUOTA, `Kuota kuis maksimal ${MAX_DAILY_QUOTA}`)
    .default(20),
});
export type CreateAllowlistEntryInput = z.infer<typeof createAllowlistEntrySchema>;

export const updateAllowlistEntrySchema = z
  .object({
    role: allowlistRoleSchema.optional(),
    daily_upload_quota: z
      .number()
      .int('Kuota unggah harus bilangan bulat')
      .min(0, 'Kuota unggah minimal 0')
      .max(MAX_DAILY_QUOTA, `Kuota unggah maksimal ${MAX_DAILY_QUOTA}`)
      .optional(),
    daily_quiz_quota: z
      .number()
      .int('Kuota kuis harus bilangan bulat')
      .min(0, 'Kuota kuis minimal 0')
      .max(MAX_DAILY_QUOTA, `Kuota kuis maksimal ${MAX_DAILY_QUOTA}`)
      .optional(),
    active: z.boolean().optional(),
  })
  .refine(
    (val) =>
      val.role !== undefined ||
      val.daily_upload_quota !== undefined ||
      val.daily_quiz_quota !== undefined ||
      val.active !== undefined,
    { message: 'Minimal satu field harus diubah' },
  );
export type UpdateAllowlistEntryInput = z.infer<typeof updateAllowlistEntrySchema>;

export const usageActionSummarySchema = z.object({
  action: z.string(),
  count: z.number().int().min(0),
  tokens_in: z.number().int().min(0),
  tokens_out: z.number().int().min(0),
});
export type UsageActionSummary = z.infer<typeof usageActionSummarySchema>;

export const accountUsageSummarySchema = z.object({
  email: z.string(),
  user_id: z.string().nullable(),
  today_upload_used: z.number().int().min(0),
  today_quiz_used: z.number().int().min(0),
  today_llm_calls: z.number().int().min(0),
  total_llm_calls: z.number().int().min(0),
  total_tokens_in: z.number().int().min(0),
  total_tokens_out: z.number().int().min(0),
});
export type AccountUsageSummary = z.infer<typeof accountUsageSummarySchema>;

export const adminUsageSummarySchema = z.object({
  timezone: z.string().min(1),
  total_requests: z.number().int().min(0),
  today_requests: z.number().int().min(0),
  total_tokens_in: z.number().int().min(0),
  total_tokens_out: z.number().int().min(0),
  by_action: z.array(usageActionSummarySchema),
  by_account: z.array(accountUsageSummarySchema).default([]),
});
export type AdminUsageSummary = z.infer<typeof adminUsageSummarySchema>;

export const resetQuotaRequestSchema = z
  .object({
    scope: z.enum(['user', 'all']),
    email: z.string().trim().toLowerCase().email('Format email tidak valid').optional(),
  })
  .refine((val) => val.scope === 'all' || Boolean(val.email), {
    message: 'Email wajib diisi saat mereset kuota per pengguna.',
  });
export type ResetQuotaRequest = z.infer<typeof resetQuotaRequestSchema>;

export const resetQuotaResponseSchema = z.object({
  reset_count: z.number().int().min(0),
  scope: z.enum(['user', 'all']),
  email: z.string().nullable().optional(),
});
export type ResetQuotaResponse = z.infer<typeof resetQuotaResponseSchema>;
