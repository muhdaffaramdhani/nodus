import { DEFAULT_MAX_UPLOAD_BYTES, DEFAULT_MAX_UPLOAD_PAGES } from '@nodus/shared';
import 'dotenv/config';
import { z } from 'zod';

const optionalTrimmedString = z
  .string()
  .trim()
  .transform((v) => (v.length === 0 ? undefined : v))
  .optional();

const envSchema = z
  .object({
    APP_MODE: z.enum(['local', 'hosted']).default('local'),
    HOST: z.string().trim().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3001),
    LOCAL_DATA_DIR: z.string().trim().min(1).default('./data'),
    DATABASE_URL: optionalTrimmedString,
    CORS_ORIGIN: z.string().trim().default('http://localhost:5173'),
    MAX_UPLOAD_BYTES: z.coerce.number().int().min(1024).default(DEFAULT_MAX_UPLOAD_BYTES),
    MAX_UPLOAD_PAGES: z.coerce.number().int().min(1).default(DEFAULT_MAX_UPLOAD_PAGES),
    CHUNK_TARGET_CHARS: z.coerce.number().int().min(500).default(12_000),
    CHARS_PER_PAGE: z.coerce.number().int().min(200).default(2_000),
    MAX_DOCX_UNCOMPRESSED_BYTES: z.coerce
      .number()
      .int()
      .min(1024)
      .default(50 * 1024 * 1024),
    MAX_IMAGE_DIMENSION: z.coerce.number().int().min(64).default(4_096),
    LLM_MODE: z.enum(['mock', 'live']).default('mock'),
    LLM_BASE_URL: z.string().trim().min(1).default('https://api.openai.com/v1'),
    LLM_API_KEY: optionalTrimmedString,
    LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
    LLM_MODEL: optionalTrimmedString,
    LLM_FALLBACK_MODEL: optionalTrimmedString,
    MODEL_EXTRACT: optionalTrimmedString,
    MODEL_EXTRACT_FALLBACK: optionalTrimmedString,
    MODEL_MERGE: optionalTrimmedString,
    MODEL_MERGE_FALLBACK: optionalTrimmedString,
    MODEL_QUIZ: optionalTrimmedString,
    MODEL_QUIZ_FALLBACK: optionalTrimmedString,
    MODEL_LIGHT: optionalTrimmedString,
    MODEL_LIGHT_FALLBACK: optionalTrimmedString,
  })
  .superRefine((val, ctx) => {
    if (val.APP_MODE === 'hosted' && !val.DATABASE_URL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL wajib diisi saat APP_MODE=hosted',
      });
    }
    if (val.LLM_MODE === 'live' && !val.LLM_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['LLM_API_KEY'],
        message: 'LLM_API_KEY wajib diisi saat LLM_MODE=live',
      });
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(raw);
}
