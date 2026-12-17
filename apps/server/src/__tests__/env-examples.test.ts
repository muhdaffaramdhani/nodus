import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');

function parseEnvKeys(fileName: string): Map<string, string> {
  const raw = readFileSync(path.join(REPO_ROOT, fileName), 'utf8');
  const map = new Map<string, string>();
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    map.set(key, val);
  }
  return map;
}

describe('Konsistensi .env.example, .env.local.example, dan .env.hosted.example (Task 6.9)', () => {
  const envTsSource = readFileSync(path.join(REPO_ROOT, 'apps/server/src/config/env.ts'), 'utf8');
  const schemaKeys = Array.from(envTsSource.matchAll(/^\s{4}([A-Z][A-Z0-9_]+):/gm)).map(
    (m) => m[1]!,
  );

  it('memuat seluruh variabel envSchema di .env.example tanpa nilai rahasia', () => {
    const full = parseEnvKeys('.env.example');
    expect(schemaKeys.length).toBeGreaterThan(20);
    for (const key of schemaKeys) {
      expect(full.has(key), `Variabel ${key} hilang dari .env.example`).toBe(true);
    }

    for (const secretKey of [
      'LLM_API_KEY',
      'DATABASE_URL',
      'SUPABASE_URL',
      'SUPABASE_ANON_KEY',
      'SUPABASE_SERVICE_ROLE_KEY',
      'CRON_SECRET',
      'ADMIN_EMAILS',
    ]) {
      expect(full.get(secretKey)).toBe('');
    }
  });

  it('.env.local.example & .env.hosted.example konsisten dengan mode masing-masing', () => {
    const localMap = parseEnvKeys('.env.local.example');
    const hostedMap = parseEnvKeys('.env.hosted.example');

    expect(localMap.get('APP_MODE')).toBe('local');
    expect(localMap.get('LLM_API_KEY')).toBe('');
    expect(localMap.has('DATABASE_URL')).toBe(false);

    expect(hostedMap.get('APP_MODE')).toBe('hosted');
    expect(hostedMap.get('DATABASE_URL')).toBe('');
    expect(hostedMap.get('SUPABASE_SERVICE_ROLE_KEY')).toBe('');
    expect(hostedMap.get('CRON_SECRET')).toBe('');
    expect(hostedMap.get('LLM_API_KEY')).toBe('');
  });
});
