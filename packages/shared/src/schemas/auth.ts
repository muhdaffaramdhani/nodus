import { z } from 'zod';

export const authConfigResponseSchema = z.discriminatedUnion('mode', [
  z.object({
    mode: z.literal('local'),
  }),
  z.object({
    mode: z.literal('hosted'),
    supabaseUrl: z.string().url(),
    supabaseAnonKey: z.string().min(1),
  }),
]);
export type AuthConfigResponse = z.infer<typeof authConfigResponseSchema>;

export const quotaActionSummarySchema = z.object({
  used: z.number().int().nonnegative(),
  limit: z.number().int().nonnegative(),
  remaining: z.number().int().nonnegative(),
});
export type QuotaActionSummary = z.infer<typeof quotaActionSummarySchema>;

export const dailyQuotaSummarySchema = z.object({
  unlimited: z.boolean(),
  timeZone: z.string().trim().min(1),
  resetAt: z.string().datetime(),
  upload: quotaActionSummarySchema.optional(),
  quiz: quotaActionSummarySchema.optional(),
});
export type DailyQuotaSummary = z.infer<typeof dailyQuotaSummarySchema>;

export const authMeResponseSchema = z.object({
  user_id: z.string().trim().min(1),
  email: z.string().email().nullable().optional(),
  role: z.enum(['user', 'admin']),
  quota: dailyQuotaSummarySchema.optional(),
});
export type AuthMeResponse = z.infer<typeof authMeResponseSchema>;
