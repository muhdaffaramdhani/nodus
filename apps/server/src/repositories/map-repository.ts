import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { links, nodes, sessions } from '../db/schema.js';
import { isSessionOwnedByUser } from './ownership.js';

export type NodeRow = typeof nodes.$inferSelect;
export type LinkRow = typeof links.$inferSelect;

export interface CreateNodeInput {
  id: string;
  session_id: string;
  parent_id: string | null;
  label: string;
  detail: string;
  level: number;
  source_doc_id: string;
  source_page: number;
  edited_by_user?: boolean;
  pos_x?: number;
  pos_y?: number;
}

export interface CreateLinkInput {
  id: string;
  session_id: string;
  from_node: string;
  to_node: string;
  label: string;
}

export async function createNode(
  userId: string,
  db: AppDatabase,
  input: CreateNodeInput,
): Promise<NodeRow | null> {
  if (!(await isSessionOwnedByUser(userId, db, input.session_id))) {
    return null;
  }

  const rows = await db
    .insert(nodes)
    .values({
      id: input.id,
      user_id: userId,
      session_id: input.session_id,
      parent_id: input.parent_id,
      label: input.label,
      detail: input.detail,
      level: input.level,
      source_doc_id: input.source_doc_id,
      source_page: input.source_page,
      edited_by_user: input.edited_by_user ?? false,
      pos_x: input.pos_x ?? 0,
      pos_y: input.pos_y ?? 0,
    })
    .returning();
  return rows[0] ?? null;
}

export async function listNodesBySession(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<NodeRow[]> {
  const rows = await db
    .select({ node: nodes })
    .from(nodes)
    .innerJoin(sessions, eq(nodes.session_id, sessions.id))
    .where(
      and(eq(nodes.session_id, sessionId), eq(sessions.user_id, userId), eq(nodes.user_id, userId)),
    );
  return rows.map((r) => r.node);
}

export async function getNodeById(
  userId: string,
  db: AppDatabase,
  nodeId: string,
): Promise<NodeRow | null> {
  const rows = await db
    .select({ node: nodes })
    .from(nodes)
    .innerJoin(sessions, eq(nodes.session_id, sessions.id))
    .where(and(eq(nodes.id, nodeId), eq(sessions.user_id, userId), eq(nodes.user_id, userId)))
    .limit(1);
  return rows[0]?.node ?? null;
}

export async function updateNode(
  userId: string,
  db: AppDatabase,
  nodeId: string,
  patch: Partial<Pick<NodeRow, 'label' | 'detail' | 'edited_by_user' | 'pos_x' | 'pos_y'>>,
): Promise<NodeRow | null> {
  const existing = await getNodeById(userId, db, nodeId);
  if (!existing) {
    return null;
  }

  const rows = await db
    .update(nodes)
    .set(patch)
    .where(and(eq(nodes.id, nodeId), eq(nodes.user_id, userId)))
    .returning();
  return rows[0] ?? null;
}

export async function deleteNode(
  userId: string,
  db: AppDatabase,
  nodeId: string,
): Promise<boolean> {
  const existing = await getNodeById(userId, db, nodeId);
  if (!existing) {
    return false;
  }

  const rows = await db
    .delete(nodes)
    .where(and(eq(nodes.id, nodeId), eq(nodes.user_id, userId)))
    .returning();
  return rows.length > 0;
}

export async function createLink(
  userId: string,
  db: AppDatabase,
  input: CreateLinkInput,
): Promise<LinkRow | null> {
  if (!(await isSessionOwnedByUser(userId, db, input.session_id))) {
    return null;
  }

  const rows = await db
    .insert(links)
    .values({
      id: input.id,
      user_id: userId,
      session_id: input.session_id,
      from_node: input.from_node,
      to_node: input.to_node,
      label: input.label,
    })
    .returning();
  return rows[0] ?? null;
}

export async function listLinksBySession(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<LinkRow[]> {
  const rows = await db
    .select({ link: links })
    .from(links)
    .innerJoin(sessions, eq(links.session_id, sessions.id))
    .where(
      and(eq(links.session_id, sessionId), eq(sessions.user_id, userId), eq(links.user_id, userId)),
    );
  return rows.map((r) => r.link);
}

export async function getLinkById(
  userId: string,
  db: AppDatabase,
  linkId: string,
): Promise<LinkRow | null> {
  const rows = await db
    .select({ link: links })
    .from(links)
    .innerJoin(sessions, eq(links.session_id, sessions.id))
    .where(and(eq(links.id, linkId), eq(sessions.user_id, userId), eq(links.user_id, userId)))
    .limit(1);
  return rows[0]?.link ?? null;
}

export async function updateLinkLabel(
  userId: string,
  db: AppDatabase,
  linkId: string,
  label: string,
): Promise<LinkRow | null> {
  const existing = await getLinkById(userId, db, linkId);
  if (!existing) {
    return null;
  }

  const rows = await db
    .update(links)
    .set({ label })
    .where(and(eq(links.id, linkId), eq(links.user_id, userId)))
    .returning();
  return rows[0] ?? null;
}

export async function deleteLink(
  userId: string,
  db: AppDatabase,
  linkId: string,
): Promise<boolean> {
  const existing = await getLinkById(userId, db, linkId);
  if (!existing) {
    return false;
  }

  const rows = await db
    .delete(links)
    .where(and(eq(links.id, linkId), eq(links.user_id, userId)))
    .returning();
  return rows.length > 0;
}
