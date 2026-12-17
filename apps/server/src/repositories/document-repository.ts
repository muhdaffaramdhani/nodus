import type { DocumentStatus } from '@nodus/shared';
import { and, asc, eq, max } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { documents, sessions } from '../db/schema.js';
import { isSessionOwnedByUser } from './ownership.js';

export type DocumentRow = typeof documents.$inferSelect;

export interface CreateDocumentInput {
  id: string;
  session_id: string;
  file_name: string;
  file_type: string;
  order_no: number;
  page_count: number | null;
  status?: DocumentStatus;
  storage_path: string;
}

export const ALLOWED_DOCUMENT_TRANSITIONS: Record<DocumentStatus, readonly DocumentStatus[]> = {
  uploaded: ['processing', 'failed'],
  processing: ['ready', 'failed'],
  ready: [],
  failed: ['processing'],
};

export class InvalidDocumentTransitionError extends Error {
  constructor(from: string, to: string) {
    super(`Transisi status dokumen tidak valid: ${from} -> ${to}`);
    this.name = 'InvalidDocumentTransitionError';
  }
}

export async function getNextDocumentOrderNo(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<number> {
  if (!(await isSessionOwnedByUser(userId, db, sessionId))) {
    return 1;
  }
  const rows = await db
    .select({ maxOrder: max(documents.order_no) })
    .from(documents)
    .where(and(eq(documents.session_id, sessionId), eq(documents.user_id, userId)));
  return (rows[0]?.maxOrder ?? 0) + 1;
}

export async function createDocument(
  userId: string,
  db: AppDatabase,
  input: CreateDocumentInput,
): Promise<DocumentRow | null> {
  if (!(await isSessionOwnedByUser(userId, db, input.session_id))) {
    return null;
  }

  const rows = await db
    .insert(documents)
    .values({
      id: input.id,
      user_id: userId,
      session_id: input.session_id,
      file_name: input.file_name,
      file_type: input.file_type,
      order_no: input.order_no,
      page_count: input.page_count,
      status: input.status ?? 'uploaded',
      storage_path: input.storage_path,
    })
    .returning();
  return rows[0] ?? null;
}

export async function listDocumentsBySession(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<DocumentRow[]> {
  const rows = await db
    .select({ doc: documents })
    .from(documents)
    .innerJoin(sessions, eq(documents.session_id, sessions.id))
    .where(
      and(
        eq(documents.session_id, sessionId),
        eq(sessions.user_id, userId),
        eq(documents.user_id, userId),
      ),
    )
    .orderBy(asc(documents.order_no));
  return rows.map((r) => r.doc);
}

export async function getDocumentById(
  userId: string,
  db: AppDatabase,
  documentId: string,
): Promise<DocumentRow | null> {
  const rows = await db
    .select({ doc: documents })
    .from(documents)
    .innerJoin(sessions, eq(documents.session_id, sessions.id))
    .where(
      and(
        eq(documents.id, documentId),
        eq(sessions.user_id, userId),
        eq(documents.user_id, userId),
      ),
    )
    .limit(1);
  return rows[0]?.doc ?? null;
}

/**
 * Satu-satunya fungsi terpusat untuk mengubah status dokumen.
 */
export async function transitionDocumentStatus(
  userId: string,
  db: AppDatabase,
  documentId: string,
  nextStatus: DocumentStatus,
  options: { errorMessage?: string | null; pageCount?: number | null } = {},
): Promise<DocumentRow | null> {
  const existing = await getDocumentById(userId, db, documentId);
  if (!existing) {
    return null;
  }

  const currentStatus = existing.status as DocumentStatus;
  const allowed = ALLOWED_DOCUMENT_TRANSITIONS[currentStatus] ?? [];
  if (!allowed.includes(nextStatus)) {
    throw new InvalidDocumentTransitionError(currentStatus, nextStatus);
  }

  const rows = await db
    .update(documents)
    .set({
      status: nextStatus,
      error_message:
        options.errorMessage !== undefined
          ? options.errorMessage
          : nextStatus === 'failed'
            ? existing.error_message
            : null,
      page_count: options.pageCount !== undefined ? options.pageCount : existing.page_count,
    })
    .where(and(eq(documents.id, documentId), eq(documents.user_id, userId)))
    .returning();
  return rows[0] ?? null;
}

export async function updateDocumentStatus(
  userId: string,
  db: AppDatabase,
  documentId: string,
  status: DocumentStatus,
  errorMessage: string | null = null,
): Promise<DocumentRow | null> {
  return transitionDocumentStatus(userId, db, documentId, status, { errorMessage });
}

export async function deleteDocument(
  userId: string,
  db: AppDatabase,
  documentId: string,
): Promise<boolean> {
  const existing = await getDocumentById(userId, db, documentId);
  if (!existing) {
    return false;
  }

  const rows = await db
    .delete(documents)
    .where(and(eq(documents.id, documentId), eq(documents.user_id, userId)))
    .returning();
  return rows.length > 0;
}
