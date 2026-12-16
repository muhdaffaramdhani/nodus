import 'dotenv/config';
import { z } from 'zod';

const envSchema = z
  .object({
    APP_MODE: z.enum(['local', 'hosted']).default('local'),
    HOST: z.string().trim().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOCAL_DATA_DIR: z.string().trim().min(1).default('./data'),
    DATABASE_URL: z.string().trim().optional(),
    CORS_ORIGIN: z.string().trim().default('http://localhost:5173'),
  })
  .superRefine((val, ctx) => {
    if (val.APP_MODE === 'hosted' && (!val.DATABASE_URL || val.DATABASE_URL.length === 0)) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL wajib diisi saat APP_MODE=hosted',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(raw);
}
