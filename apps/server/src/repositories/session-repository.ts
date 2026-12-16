import { and, count, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { documents, nodes, sessions } from '../db/schema.js';

export type SessionRow = typeof sessions.$inferSelect;

export interface SessionWithStats extends SessionRow {
  document_count: number;
  node_count: number;
}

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

export async function listSessionsWithStats(
  userId: string,
  db: AppDatabase,
): Promise<SessionWithStats[]> {
  const [sessionRows, docCounts, nodeCounts] = await Promise.all([
    listSessions(userId, db),
    db
      .select({ session_id: documents.session_id, total: count() })
      .from(documents)
      .where(eq(documents.user_id, userId))
      .groupBy(documents.session_id),
    db
      .select({ session_id: nodes.session_id, total: count() })
      .from(nodes)
      .where(eq(nodes.user_id, userId))
      .groupBy(nodes.session_id),
  ]);

  const docCountBySession = new Map(docCounts.map((r) => [r.session_id, Number(r.total)]));
  const nodeCountBySession = new Map(nodeCounts.map((r) => [r.session_id, Number(r.total)]));

  return sessionRows.map((row) => ({
    ...row,
    document_count: docCountBySession.get(row.id) ?? 0,
    node_count: nodeCountBySession.get(row.id) ?? 0,
  }));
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
