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

export const authMeResponseSchema = z.object({
  user_id: z.string().trim().min(1),
  email: z.string().email().nullable().optional(),
  role: z.enum(['user', 'admin']),
});
export type AuthMeResponse = z.infer<typeof authMeResponseSchema>;
