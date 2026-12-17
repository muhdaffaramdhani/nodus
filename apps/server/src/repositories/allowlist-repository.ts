import { eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { allowlist } from '../db/schema.js';

export type AllowlistRow = typeof allowlist.$inferSelect;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function parseAdminEmails(rawCsv: string | undefined): string[] {
  if (!rawCsv) {
    return [];
  }
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const part of rawCsv.split(',')) {
    const normalized = normalizeEmail(part);
    if (normalized.length > 0 && normalized.includes('@') && !seen.has(normalized)) {
      seen.add(normalized);
      emails.push(normalized);
    }
  }
  return emails;
}

export async function getAllowlistByEmail(
  db: AppDatabase,
  email: string,
): Promise<AllowlistRow | null> {
  const normalized = normalizeEmail(email);
  if (!normalized) {
    return null;
  }
  const rows = await db.select().from(allowlist).where(eq(allowlist.email, normalized)).limit(1);
  return rows[0] ?? null;
}

/**
 * Menyemai email admin awal dari ADMIN_EMAILS secara idempoten.
 * Memastikan admin tetap aktif dengan role='admin'.
 */
export async function seedAdminAllowlist(
  db: AppDatabase,
  adminEmailsCsv: string | undefined,
): Promise<number> {
  const emails = parseAdminEmails(adminEmailsCsv);
  if (emails.length === 0) {
    return 0;
  }

  for (const email of emails) {
    await db
      .insert(allowlist)
      .values({
        email,
        role: 'admin',
        active: true,
      })
      .onConflictDoUpdate({
        target: allowlist.email,
        set: {
          role: 'admin',
          active: true,
        },
      });
  }

  return emails.length;
}
