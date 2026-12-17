import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_MAX_UPLOAD_BYTES, DEFAULT_MAX_UPLOAD_PAGES } from '@nodus/shared';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(__dirname, '../../../../.env');
if (existsSync(rootEnvPath)) {
  dotenv.config({ path: rootEnvPath });
}
dotenv.config();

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
    WEB_DIST_DIR: optionalTrimmedString,
    DATABASE_URL: optionalTrimmedString,
    CORS_ORIGIN: z.string().trim().optional(),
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
    PDF_RENDER_SCALE: z.coerce.number().min(0.5).max(3).default(1.5),
    PDF_MAX_RENDER_PIXELS: z.coerce.number().int().min(100_000).default(2_400_000),
    LLM_MODE: z.enum(['mock', 'live']).default('mock'),
    LLM_BASE_URL: z.string().trim().min(1).default('https://api.openai.com/v1'),
    LLM_API_KEY: optionalTrimmedString,
    LLM_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30000),
    LLM_RESPONSE_FORMAT: z.enum(['json_schema', 'json_object', 'none']).default('json_schema'),
    LLM_MAX_TOKENS: z.coerce.number().int().min(256).max(8192).default(8192),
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
    SUPABASE_URL: optionalTrimmedString,
    SUPABASE_ANON_KEY: optionalTrimmedString,
    SUPABASE_SERVICE_ROLE_KEY: optionalTrimmedString,
    SUPABASE_STORAGE_BUCKET: z.string().trim().min(1).default('documents'),
    SUPABASE_SIGNED_URL_EXPIRES_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
    HOSTED_MAX_UPLOAD_BYTES: z.coerce
      .number()
      .int()
      .min(1024)
      .max(20 * 1024 * 1024)
      .default(4_000_000),
    PENDING_UPLOAD_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
    MAX_CHUNKS_PER_DOCUMENT: z.coerce.number().int().min(1).max(100).default(20),
    MAX_LLM_CALLS_PER_DOCUMENT: z.coerce.number().int().min(1).max(300).default(40),
    PROCESSING_LOCK_TTL_SECONDS: z.coerce.number().int().min(10).max(300).default(60),
    CRON_SECRET: optionalTrimmedString,
    ADMIN_EMAILS: optionalTrimmedString,
    QUOTA_TIMEZONE: z
      .string()
      .trim()
      .min(1)
      .default('Asia/Jakarta')
      .refine(
        (tz) => {
          try {
            new Intl.DateTimeFormat('en-US', { timeZone: tz });
            return true;
          } catch {
            return false;
          }
        },
        { message: 'QUOTA_TIMEZONE harus berupa nama zona waktu IANA yang valid' },
      ),
    MAX_DOCUMENT_RETRIES_PER_DAY: z.coerce.number().int().min(0).max(50).default(3),
    RATE_LIMIT_ENABLED: z
      .enum(['true', 'false'])
      .default('true')
      .transform((v) => v === 'true'),
    RATE_LIMIT_WINDOW_SECONDS: z.coerce.number().int().min(10).max(3600).default(60),
    RATE_LIMIT_API_MAX: z.coerce.number().int().min(1).max(10_000).default(120),
    RATE_LIMIT_HEAVY_MAX: z.coerce.number().int().min(1).max(1_000).default(20),
  })
  .superRefine((val, ctx) => {
    if (val.APP_MODE === 'hosted') {
      const corsCheck = validateHostedCorsOrigin(val.CORS_ORIGIN);
      if (!corsCheck.ok) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGIN'],
          message: corsCheck.error,
        });
      }
    }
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

export function validateHostedCorsOrigin(
  raw: string | undefined,
): { ok: true; origins: string[] } | { ok: false; error: string } {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) {
    return { ok: true, origins: [] };
  }

  const parts = trimmed.split(',').map((p) => p.trim());
  const origins: string[] = [];
  const seen = new Set<string>();

  for (const part of parts) {
    if (!part || part.includes('*')) {
      return {
        ok: false,
        error:
          'CORS_ORIGIN di mode hosted harus berupa daftar origin HTTPS yang valid dipisah koma (tanpa wildcard *), atau kosong untuk same-origin.',
      };
    }

    let parsed: URL;
    try {
      parsed = new URL(part);
    } catch {
      return {
        ok: false,
        error: `CORS_ORIGIN tidak valid: "${part}" bukan URL origin yang sah.`,
      };
    }

    if (parsed.protocol !== 'https:' || parsed.origin !== part) {
      return {
        ok: false,
        error: `CORS_ORIGIN di mode hosted wajib berupa origin HTTPS eksak tanpa path/trailing slash (ditemukan: "${part}").`,
      };
    }

    if (!seen.has(part)) {
      seen.add(part);
      origins.push(part);
    }
  }

  return { ok: true, origins };
}

export function parseCorsOrigins(appMode: 'local' | 'hosted', raw: string | undefined): string[] {
  if (appMode === 'hosted') {
    const res = validateHostedCorsOrigin(raw);
    if (!res.ok) {
      throw new Error(res.error);
    }
    return res.origins;
  }

  const trimmed = raw?.trim();
  if (!trimmed) {
    return ['http://localhost:5173'];
  }
  return Array.from(
    new Set(
      trimmed
        .split(',')
        .map((p) => p.trim())
        .filter((p) => p.length > 0),
    ),
  );
}

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(raw: Record<string, string | undefined> = process.env): AppEnv {
  return envSchema.parse(raw);
}
