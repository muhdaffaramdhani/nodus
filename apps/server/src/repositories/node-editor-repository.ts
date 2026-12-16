import { randomUUID } from 'node:crypto';
import { MAX_MANUAL_NODES_PER_MAP, type DeleteNodePreviewResponse } from '@nodus/shared';
import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { nodes, sessions } from '../db/schema.js';
import type { NodeRow } from './map-repository.js';
import { cleanupDeletedNodesInTransaction } from './node-cleanup.js';

export function collectSubtreeIds(
  allNodes: readonly { id: string; parent_id: string | null; edited_by_user: boolean }[],
  rootNodeId: string,
): { subtreeIds: string[]; descendantCount: number; editedDescendantCount: number } {
  const childrenByParent = new Map<string, (typeof allNodes)[number][]>();
  for (const n of allNodes) {
    if (n.parent_id === null) {
      continue;
    }
    const list = childrenByParent.get(n.parent_id);
    if (list) {
      list.push(n);
    } else {
      childrenByParent.set(n.parent_id, [n]);
    }
  }

  const subtreeIds: string[] = [];
  const visited = new Set<string>();
  const queue = [rootNodeId];
  let editedDescendantCount = 0;

  while (queue.length > 0) {
    const currentId = queue.shift();
    if (!currentId || visited.has(currentId)) {
      continue;
    }
    visited.add(currentId);
    subtreeIds.push(currentId);
    for (const child of childrenByParent.get(currentId) ?? []) {
      if (!visited.has(child.id)) {
        if (child.edited_by_user) {
          editedDescendantCount += 1;
        }
        queue.push(child.id);
      }
    }
  }

  return {
    subtreeIds,
    descendantCount: Math.max(0, subtreeIds.length - 1),
    editedDescendantCount,
  };
}

export type CreateManualNodeResult =
  | { kind: 'session_not_found' }
  | { kind: 'parent_not_found' }
  | { kind: 'limit_reached'; currentCount: number; limit: number }
  | { kind: 'created'; node: NodeRow };

export async function createManualNodeInTransaction(
  userId: string,
  db: AppDatabase,
  input: {
    sessionId: string;
    parentId: string;
    label: string;
    detail: string;
  },
): Promise<CreateManualNodeResult> {
  return db.transaction(async (tx) => {
    const ownedSession = await tx
      .select({ id: sessions.id })
      .from(sessions)
      .where(and(eq(sessions.id, input.sessionId), eq(sessions.user_id, userId)))
      .limit(1);

    if (ownedSession.length === 0) {
      return { kind: 'session_not_found' };
    }

    const sessionNodes = await tx
      .select()
      .from(nodes)
      .where(and(eq(nodes.session_id, input.sessionId), eq(nodes.user_id, userId)));

    if (sessionNodes.length >= MAX_MANUAL_NODES_PER_MAP) {
      return {
        kind: 'limit_reached',
        currentCount: sessionNodes.length,
        limit: MAX_MANUAL_NODES_PER_MAP,
      };
    }

    const parent = sessionNodes.find((n) => n.id === input.parentId);
    if (!parent) {
      return { kind: 'parent_not_found' };
    }

    const inserted = await tx
      .insert(nodes)
      .values({
        id: randomUUID(),
        user_id: userId,
        session_id: input.sessionId,
        parent_id: parent.id,
        label: input.label,
        detail: input.detail,
        level: parent.level + 1,
        source_doc_id: null,
        source_page: null,
        edited_by_user: true,
        pos_x: 0,
        pos_y: 0,
      })
      .returning();

    const node = inserted[0];
    if (!node) {
      throw new Error('Gagal membuat simpul baru');
    }
    return { kind: 'created', node };
  });
}

export async function updateNodeByUser(
  userId: string,
  db: AppDatabase,
  input: {
    nodeId: string;
    label?: string;
    detail?: string;
  },
): Promise<NodeRow | null> {
  const existing = await db
    .select({ node: nodes })
    .from(nodes)
    .innerJoin(sessions, eq(nodes.session_id, sessions.id))
    .where(and(eq(nodes.id, input.nodeId), eq(nodes.user_id, userId), eq(sessions.user_id, userId)))
    .limit(1);

  const current = existing[0]?.node;
  if (!current) {
    return null;
  }

  const updated = await db
    .update(nodes)
    .set({
      ...(input.label !== undefined ? { label: input.label } : {}),
      ...(input.detail !== undefined ? { detail: input.detail } : {}),
      edited_by_user: true,
    })
    .where(and(eq(nodes.id, current.id), eq(nodes.user_id, userId)))
    .returning();

  return updated[0] ?? null;
}

export type DeleteNodePreviewResult =
  { kind: 'not_found' } | { kind: 'is_root' } | { kind: 'ok'; preview: DeleteNodePreviewResponse };

export async function getDeleteNodePreviewInDb(
  userId: string,
  db: AppDatabase,
  nodeId: string,
): Promise<DeleteNodePreviewResult> {
  const rows = await db
    .select({ node: nodes })
    .from(nodes)
    .innerJoin(sessions, eq(nodes.session_id, sessions.id))
    .where(and(eq(nodes.id, nodeId), eq(nodes.user_id, userId), eq(sessions.user_id, userId)))
    .limit(1);

  const target = rows[0]?.node;
  if (!target) {
    return { kind: 'not_found' };
  }
  if (target.parent_id === null) {
    return { kind: 'is_root' };
  }

  const sessionNodes = await db
    .select({ id: nodes.id, parent_id: nodes.parent_id, edited_by_user: nodes.edited_by_user })
    .from(nodes)
    .where(and(eq(nodes.session_id, target.session_id), eq(nodes.user_id, userId)));

  const stats = collectSubtreeIds(sessionNodes, target.id);
  return {
    kind: 'ok',
    preview: {
      node_id: target.id,
      label: target.label,
      descendant_count: stats.descendantCount,
      edited_descendant_count: stats.editedDescendantCount,
    },
  };
}

export type DeleteNodeSubtreeResult =
  { kind: 'not_found' } | { kind: 'is_root' } | { kind: 'deleted'; deletedNodeIds: string[] };

export async function deleteNodeSubtreeInTransaction(
  userId: string,
  db: AppDatabase,
  nodeId: string,
): Promise<DeleteNodeSubtreeResult> {
  return db.transaction(async (tx) => {
    const rows = await tx
      .select({ node: nodes })
      .from(nodes)
      .innerJoin(sessions, eq(nodes.session_id, sessions.id))
      .where(and(eq(nodes.id, nodeId), eq(nodes.user_id, userId), eq(sessions.user_id, userId)))
      .limit(1);

    const target = rows[0]?.node;
    if (!target) {
      return { kind: 'not_found' };
    }
    if (target.parent_id === null) {
      return { kind: 'is_root' };
    }

    const sessionNodes = await tx
      .select({ id: nodes.id, parent_id: nodes.parent_id, edited_by_user: nodes.edited_by_user })
      .from(nodes)
      .where(and(eq(nodes.session_id, target.session_id), eq(nodes.user_id, userId)));

    const { subtreeIds } = collectSubtreeIds(sessionNodes, target.id);
    await cleanupDeletedNodesInTransaction(tx as unknown as AppDatabase, {
      userId,
      sessionId: target.session_id,
      deleteNodeIds: subtreeIds,
    });

    return { kind: 'deleted', deletedNodeIds: subtreeIds };
  });
}
