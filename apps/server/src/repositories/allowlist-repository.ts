import type {
  AllowlistEntry,
  CreateAllowlistEntryInput,
  UpdateAllowlistEntryInput,
} from '@nodus/shared';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AppDatabase } from '../db/index.js';
import { allowlist } from '../db/schema.js';

export type AllowlistRow = typeof allowlist.$inferSelect;

export class AllowlistError extends Error {
  readonly status: 400 | 404 | 409;

  constructor(status: 400 | 404 | 409, message: string) {
    super(message);
    this.name = 'AllowlistError';
    this.status = status;
  }
}

export function toAllowlistEntry(row: AllowlistRow): AllowlistEntry {
  return {
    email: row.email,
    role: row.role === 'admin' ? 'admin' : 'user',
    daily_upload_quota: row.daily_upload_quota,
    daily_quiz_quota: row.daily_quiz_quota,
    active: row.active,
  };
}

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

const strictEmailSchema = z.string().email();

/**
 * Mem-parse dan memvalidasi ADMIN_EMAILS secara ketat untuk skrip seed manual.
 * Menolak nilai kosong atau format email tidak valid.
 */
export function parseAndValidateAdminEmails(rawCsv: string | undefined): string[] {
  const trimmed = rawCsv?.trim() ?? '';
  if (!trimmed) {
    throw new Error('ADMIN_EMAILS wajib diisi (daftar email admin dipisah koma).');
  }

  const seen = new Set<string>();
  const emails: string[] = [];

  for (const rawPart of trimmed.split(',')) {
    const normalized = normalizeEmail(rawPart);
    if (!normalized) {
      throw new Error('ADMIN_EMAILS mengandung entri kosong (koma berlebih).');
    }
    const parsed = strictEmailSchema.safeParse(normalized);
    if (!parsed.success) {
      throw new Error(`Format email tidak valid pada ADMIN_EMAILS: "${rawPart.trim()}"`);
    }
    if (!seen.has(normalized)) {
      seen.add(normalized);
      emails.push(normalized);
    }
  }

  return emails;
}

/**
 * Menyemai email admin awal dari ADMIN_EMAILS secara idempoten (ON CONFLICT DO NOTHING).
 * Tidak pernah mengaktifkan kembali atau menaikkan role akun yang sudah ada.
 */
export async function seedAdminAllowlist(
  db: AppDatabase,
  adminEmailsCsv: string | undefined,
): Promise<number> {
  const emails = parseAdminEmails(adminEmailsCsv);
  if (emails.length === 0) {
    return 0;
  }

  let added = 0;
  for (const email of emails) {
    const inserted = await db
      .insert(allowlist)
      .values({
        email,
        role: 'admin',
        active: true,
      })
      .onConflictDoNothing({ target: allowlist.email })
      .returning();
    if (inserted.length > 0) {
      added += 1;
    }
  }

  return added;
}

export async function seedAdminAllowlistManual(
  db: AppDatabase,
  adminEmailsCsv: string | undefined,
): Promise<{ total: number; added: number; skipped: number }> {
  const emails = parseAndValidateAdminEmails(adminEmailsCsv);
  let added = 0;

  for (const email of emails) {
    const inserted = await db
      .insert(allowlist)
      .values({
        email,
        role: 'admin',
        active: true,
      })
      .onConflictDoNothing({ target: allowlist.email })
      .returning();
    if (inserted.length > 0) {
      added += 1;
    }
  }

  return {
    total: emails.length,
    added,
    skipped: emails.length - added,
  };
}

export async function listAllowlistEntries(db: AppDatabase): Promise<AllowlistEntry[]> {
  const rows = await db.select().from(allowlist).orderBy(asc(allowlist.email));
  return rows.map(toAllowlistEntry);
}

export async function createAllowlistEntry(
  db: AppDatabase,
  input: CreateAllowlistEntryInput,
): Promise<AllowlistEntry> {
  const email = normalizeEmail(input.email);
  const inserted = await db
    .insert(allowlist)
    .values({
      email,
      role: input.role,
      daily_upload_quota: input.daily_upload_quota,
      daily_quiz_quota: input.daily_quiz_quota,
      active: true,
    })
    .onConflictDoNothing({ target: allowlist.email })
    .returning();

  const row = inserted[0];
  if (!row) {
    throw new AllowlistError(409, 'Email sudah terdaftar di allowlist.');
  }
  return toAllowlistEntry(row);
}

export async function updateAllowlistEntrySafe(
  db: AppDatabase,
  targetEmail: string,
  patch: UpdateAllowlistEntryInput,
  actorEmail?: string,
): Promise<AllowlistEntry> {
  const normalizedTarget = normalizeEmail(targetEmail);
  const normalizedActor = actorEmail ? normalizeEmail(actorEmail) : null;

  if (
    normalizedActor &&
    normalizedTarget === normalizedActor &&
    (patch.active === false || patch.role === 'user')
  ) {
    throw new AllowlistError(
      400,
      'Anda tidak dapat menonaktifkan atau mencabut role admin milik Anda sendiri.',
    );
  }

  return db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(allowlist)
      .where(eq(allowlist.email, normalizedTarget))
      .for('update')
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new AllowlistError(404, 'Email tidak ditemukan di allowlist.');
    }

    const nextRole = patch.role ?? (existing.role === 'admin' ? 'admin' : 'user');
    const nextActive = patch.active ?? existing.active;
    const isLosingAdmin =
      existing.role === 'admin' && existing.active && (nextRole !== 'admin' || !nextActive);

    if (isLosingAdmin) {
      const activeAdmins = await tx
        .select({ email: allowlist.email })
        .from(allowlist)
        .where(and(eq(allowlist.role, 'admin'), eq(allowlist.active, true)))
        .for('update');

      if (activeAdmins.length <= 1) {
        throw new AllowlistError(
          400,
          'Tidak dapat menonaktifkan atau menurunkan role admin aktif terakhir.',
        );
      }
    }

    const updatedRows = await tx
      .update(allowlist)
      .set({
        ...(patch.role !== undefined ? { role: patch.role } : {}),
        ...(patch.daily_upload_quota !== undefined
          ? { daily_upload_quota: patch.daily_upload_quota }
          : {}),
        ...(patch.daily_quiz_quota !== undefined
          ? { daily_quiz_quota: patch.daily_quiz_quota }
          : {}),
        ...(patch.active !== undefined ? { active: patch.active } : {}),
      })
      .where(eq(allowlist.email, normalizedTarget))
      .returning();

    const updated = updatedRows[0];
    if (!updated) {
      throw new AllowlistError(404, 'Email tidak ditemukan di allowlist.');
    }
    return toAllowlistEntry(updated);
  });
}

export async function deleteAllowlistEntrySafe(
  db: AppDatabase,
  targetEmail: string,
  actorEmail?: string,
): Promise<void> {
  const normalizedTarget = normalizeEmail(targetEmail);
  const normalizedActor = actorEmail ? normalizeEmail(actorEmail) : null;

  if (normalizedActor && normalizedTarget === normalizedActor) {
    throw new AllowlistError(400, 'Anda tidak dapat menghapus akun admin milik Anda sendiri.');
  }

  await db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(allowlist)
      .where(eq(allowlist.email, normalizedTarget))
      .for('update')
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new AllowlistError(404, 'Email tidak ditemukan di allowlist.');
    }

    if (existing.role === 'admin' && existing.active) {
      const activeAdmins = await tx
        .select({ email: allowlist.email })
        .from(allowlist)
        .where(and(eq(allowlist.role, 'admin'), eq(allowlist.active, true)))
        .for('update');

      if (activeAdmins.length <= 1) {
        throw new AllowlistError(400, 'Tidak dapat menghapus admin aktif terakhir.');
      }
    }

    await tx.delete(allowlist).where(eq(allowlist.email, normalizedTarget));
  });
}
