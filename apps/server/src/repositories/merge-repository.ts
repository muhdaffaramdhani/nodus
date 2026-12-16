import type { MergeDraftStatus, MergeOperation } from '@nodus/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { mergeDrafts, sessions } from '../db/schema.js';
import { isSessionOwnedByUser } from './ownership.js';

export type MergeDraftRow = typeof mergeDrafts.$inferSelect;

export interface CreateMergeDraftInput {
  id: string;
  session_id: string;
  document_id: string;
  operations_json: MergeOperation[];
}

export async function createMergeDraftIdempotent(
  userId: string,
  db: AppDatabase,
  input: CreateMergeDraftInput,
): Promise<{ draft: MergeDraftRow; created: boolean } | null> {
  if (!(await isSessionOwnedByUser(userId, db, input.session_id))) {
    return null;
  }

  const inserted = await db
    .insert(mergeDrafts)
    .values({
      id: input.id,
      user_id: userId,
      session_id: input.session_id,
      document_id: input.document_id,
      operations_json: input.operations_json,
      status: 'pending',
    })
    .onConflictDoNothing({
      target: [mergeDrafts.document_id, mergeDrafts.user_id],
      where: sql`${mergeDrafts.status} = 'pending'`,
    })
    .returning();

  if (inserted[0]) {
    return { draft: inserted[0], created: true };
  }

  const existing = await db
    .select()
    .from(mergeDrafts)
    .where(
      and(
        eq(mergeDrafts.document_id, input.document_id),
        eq(mergeDrafts.user_id, userId),
        eq(mergeDrafts.status, 'pending'),
      ),
    )
    .limit(1);

  if (!existing[0]) {
    return null;
  }

  return { draft: existing[0], created: false };
}

export async function getPendingMergeDraftByDocument(
  userId: string,
  db: AppDatabase,
  documentId: string,
): Promise<MergeDraftRow | null> {
  const rows = await db
    .select({ draft: mergeDrafts })
    .from(mergeDrafts)
    .innerJoin(sessions, eq(mergeDrafts.session_id, sessions.id))
    .where(
      and(
        eq(mergeDrafts.document_id, documentId),
        eq(mergeDrafts.user_id, userId),
        eq(sessions.user_id, userId),
        eq(mergeDrafts.status, 'pending'),
      ),
    )
    .limit(1);
  return rows[0]?.draft ?? null;
}

export async function listPendingMergeDraftsBySession(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<MergeDraftRow[]> {
  const rows = await db
    .select({ draft: mergeDrafts })
    .from(mergeDrafts)
    .innerJoin(sessions, eq(mergeDrafts.session_id, sessions.id))
    .where(
      and(
        eq(mergeDrafts.session_id, sessionId),
        eq(mergeDrafts.user_id, userId),
        eq(sessions.user_id, userId),
        eq(mergeDrafts.status, 'pending'),
      ),
    );
  return rows.map((r) => r.draft);
}

export async function getMergeDraftById(
  userId: string,
  db: AppDatabase,
  draftId: string,
): Promise<MergeDraftRow | null> {
  const rows = await db
    .select({ draft: mergeDrafts })
    .from(mergeDrafts)
    .innerJoin(sessions, eq(mergeDrafts.session_id, sessions.id))
    .where(
      and(
        eq(mergeDrafts.id, draftId),
        eq(mergeDrafts.user_id, userId),
        eq(sessions.user_id, userId),
      ),
    )
    .limit(1);
  return rows[0]?.draft ?? null;
}

export async function updateMergeDraftStatus(
  userId: string,
  db: AppDatabase,
  draftId: string,
  status: MergeDraftStatus,
): Promise<MergeDraftRow | null> {
  const existing = await getMergeDraftById(userId, db, draftId);
  if (!existing) {
    return null;
  }

  const rows = await db
    .update(mergeDrafts)
    .set({ status })
    .where(and(eq(mergeDrafts.id, draftId), eq(mergeDrafts.user_id, userId)))
    .returning();
  return rows[0] ?? null;
}
