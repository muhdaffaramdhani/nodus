import { and, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { sessions } from '../db/schema.js';

export type SessionRow = typeof sessions.$inferSelect;

export interface CreateSessionInput {
  id: string;
  title: string;
}

export async function listSessions(userId: string, db: AppDatabase): Promise<SessionRow[]> {
  return db
    .select()
    .from(sessions)
    .where(eq(sessions.user_id, userId))
    .orderBy(desc(sessions.created_at));
}

export async function getSessionById(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<SessionRow | null> {
  const rows = await db
    .select()
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.user_id, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function createSession(
  userId: string,
  db: AppDatabase,
  input: CreateSessionInput,
): Promise<SessionRow> {
  const rows = await db
    .insert(sessions)
    .values({
      id: input.id,
      user_id: userId,
      title: input.title,
    })
    .returning();
  return rows[0]!;
}

export async function renameSession(
  userId: string,
  db: AppDatabase,
  sessionId: string,
  title: string,
): Promise<SessionRow | null> {
  const rows = await db
    .update(sessions)
    .set({ title })
    .where(and(eq(sessions.id, sessionId), eq(sessions.user_id, userId)))
    .returning();
  return rows[0] ?? null;
}

export async function deleteSession(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<boolean> {
  const rows = await db
    .delete(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.user_id, userId)))
    .returning();
  return rows.length > 0;
}
