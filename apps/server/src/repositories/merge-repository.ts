import { randomUUID } from 'node:crypto';
import {
  MAX_DETAIL_CHARS,
  MAX_NODES_PER_DOCUMENT,
  type MergeDraftStatus,
  type MergeOperation,
  type SkippedMergeOperation,
} from '@nodus/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { links, mergeDrafts, nodeSources, nodes, sessions } from '../db/schema.js';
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

export async function rejectMergeDraftPending(
  userId: string,
  db: AppDatabase,
  draftId: string,
): Promise<'rejected' | 'not_found' | 'already_processed'> {
  const claimed = await db
    .update(mergeDrafts)
    .set({ status: 'rejected' })
    .where(
      and(
        eq(mergeDrafts.id, draftId),
        eq(mergeDrafts.user_id, userId),
        eq(mergeDrafts.status, 'pending'),
      ),
    )
    .returning();

  if (claimed[0]) {
    return 'rejected';
  }

  const existing = await getMergeDraftById(userId, db, draftId);
  if (!existing) {
    return 'not_found';
  }
  return 'already_processed';
}

export type ApplyMergeTransactionResult =
  | { kind: 'not_found' }
  | { kind: 'rejected' }
  | { kind: 'already_applied'; draft_id: string }
  | {
      kind: 'applied';
      draft_id: string;
      applied_count: number;
      created_node_ids: string[];
      updated_node_ids: string[];
      skipped_operations: SkippedMergeOperation[];
    };

export async function applyMergeDraftInTransaction(
  userId: string,
  db: AppDatabase,
  input: {
    draftId: string;
    selectedIndices: readonly number[];
  },
): Promise<ApplyMergeTransactionResult> {
  return db.transaction(async (tx) => {
    const claimed = await tx
      .update(mergeDrafts)
      .set({ status: 'applied' })
      .where(
        and(
          eq(mergeDrafts.id, input.draftId),
          eq(mergeDrafts.user_id, userId),
          eq(mergeDrafts.status, 'pending'),
        ),
      )
      .returning();

    const draft = claimed[0];
    if (!draft) {
      const existing = await tx
        .select({ d: mergeDrafts })
        .from(mergeDrafts)
        .innerJoin(sessions, eq(mergeDrafts.session_id, sessions.id))
        .where(
          and(
            eq(mergeDrafts.id, input.draftId),
            eq(mergeDrafts.user_id, userId),
            eq(sessions.user_id, userId),
          ),
        )
        .limit(1);

      const row = existing[0]?.d;
      if (!row) {
        return { kind: 'not_found' };
      }
      if (row.status === 'applied') {
        return { kind: 'already_applied', draft_id: row.id };
      }
      return { kind: 'rejected' };
    }

    const existingNodes = await tx
      .select()
      .from(nodes)
      .where(and(eq(nodes.session_id, draft.session_id), eq(nodes.user_id, userId)));

    const nodeStateById = new Map(
      existingNodes.map((n) => [
        n.id,
        { level: n.level, detail: n.detail, edited_by_user: n.edited_by_user },
      ]),
    );

    const tempIdToRealId = new Map<string, string>();
    const createdNodeIds: string[] = [];
    const updatedNodeIds = new Set<string>();
    const skippedOperations: SkippedMergeOperation[] = [];
    let addNodeCount = 0;
    let appliedCount = 0;

    const sortedUniqueIndices = [...new Set(input.selectedIndices)]
      .filter((idx) => idx >= 0 && idx < draft.operations_json.length)
      .sort((a, b) => a - b);

    for (const index of sortedUniqueIndices) {
      const op = draft.operations_json[index];
      if (!op) {
        continue;
      }

      switch (op.type) {
        case 'add_node': {
          if (addNodeCount >= MAX_NODES_PER_DOCUMENT) {
            skippedOperations.push({
              index,
              type: op.type,
              reason: `Melebihi batas ${MAX_NODES_PER_DOCUMENT} simpul per draf.`,
            });
            break;
          }

          const resolvedParentId = tempIdToRealId.get(op.parent_id) ?? op.parent_id;
          const parentState = nodeStateById.get(resolvedParentId);
          if (!parentState) {
            skippedOperations.push({
              index,
              type: op.type,
              reason: 'Simpul induk tidak ditemukan atau tidak dipilih.',
            });
            break;
          }

          const newId = randomUUID();
          const newLevel = parentState.level + 1;
          const sourceDocId = op.source.doc_id ?? draft.document_id;
          const sourcePage = Math.max(1, op.source.page);

          await tx.insert(nodes).values({
            id: newId,
            user_id: userId,
            session_id: draft.session_id,
            parent_id: resolvedParentId,
            label: op.label,
            detail: op.detail,
            level: newLevel,
            source_doc_id: sourceDocId,
            source_page: sourcePage,
            edited_by_user: false,
            pos_x: 0,
            pos_y: 0,
          });

          await tx
            .insert(nodeSources)
            .values({
              id: randomUUID(),
              user_id: userId,
              session_id: draft.session_id,
              node_id: newId,
              document_id: sourceDocId,
              page: sourcePage,
            })
            .onConflictDoNothing({
              target: [nodeSources.node_id, nodeSources.document_id],
            });

          tempIdToRealId.set(op.temp_id, newId);
          nodeStateById.set(newId, {
            level: newLevel,
            detail: op.detail,
            edited_by_user: false,
          });
          createdNodeIds.push(newId);
          addNodeCount += 1;
          appliedCount += 1;
          break;
        }

        case 'extend_detail': {
          const targetId = tempIdToRealId.get(op.node_id) ?? op.node_id;
          const targetState = nodeStateById.get(targetId);
          if (!targetState) {
            skippedOperations.push({
              index,
              type: op.type,
              reason: 'Simpul tujuan tidak ditemukan.',
            });
            break;
          }
          if (targetState.edited_by_user) {
            skippedOperations.push({
              index,
              type: op.type,
              reason: 'Simpul sudah diedit pengguna sehingga tidak ditimpa.',
            });
            break;
          }

          const combined = `${targetState.detail} ${op.additional_detail}`
            .trim()
            .slice(0, MAX_DETAIL_CHARS);
          await tx
            .update(nodes)
            .set({ detail: combined })
            .where(and(eq(nodes.id, targetId), eq(nodes.user_id, userId)));

          const sourceDocId = op.source?.doc_id ?? draft.document_id;
          const sourcePage = Math.max(1, op.source?.page ?? 1);
          await tx
            .insert(nodeSources)
            .values({
              id: randomUUID(),
              user_id: userId,
              session_id: draft.session_id,
              node_id: targetId,
              document_id: sourceDocId,
              page: sourcePage,
            })
            .onConflictDoNothing({
              target: [nodeSources.node_id, nodeSources.document_id],
            });

          targetState.detail = combined;
          updatedNodeIds.add(targetId);
          appliedCount += 1;
          break;
        }

        case 'merge_into': {
          const targetId = tempIdToRealId.get(op.target_node_id) ?? op.target_node_id;
          const targetState = nodeStateById.get(targetId);
          if (!targetState) {
            skippedOperations.push({
              index,
              type: op.type,
              reason: 'Simpul target penggabungan tidak ditemukan.',
            });
            break;
          }

          if (op.additional_detail && !targetState.edited_by_user) {
            const combined = `${targetState.detail} ${op.additional_detail}`
              .trim()
              .slice(0, MAX_DETAIL_CHARS);
            await tx
              .update(nodes)
              .set({ detail: combined })
              .where(and(eq(nodes.id, targetId), eq(nodes.user_id, userId)));
            targetState.detail = combined;
          }

          const sourceDocId = op.source.doc_id ?? draft.document_id;
          const sourcePage = Math.max(1, op.source.page);
          await tx
            .insert(nodeSources)
            .values({
              id: randomUUID(),
              user_id: userId,
              session_id: draft.session_id,
              node_id: targetId,
              document_id: sourceDocId,
              page: sourcePage,
            })
            .onConflictDoNothing({
              target: [nodeSources.node_id, nodeSources.document_id],
            });

          updatedNodeIds.add(targetId);
          appliedCount += 1;
          break;
        }

        case 'add_link': {
          const fromId = tempIdToRealId.get(op.from) ?? op.from;
          const toId = tempIdToRealId.get(op.to) ?? op.to;
          if (!nodeStateById.has(fromId) || !nodeStateById.has(toId) || fromId === toId) {
            skippedOperations.push({
              index,
              type: op.type,
              reason: 'Simpul asal atau tujuan hubungan tidak tersedia.',
            });
            break;
          }

          await tx.insert(links).values({
            id: randomUUID(),
            user_id: userId,
            session_id: draft.session_id,
            from_node: fromId,
            to_node: toId,
            label: op.label,
          });
          appliedCount += 1;
          break;
        }
      }
    }

    return {
      kind: 'applied',
      draft_id: draft.id,
      applied_count: appliedCount,
      created_node_ids: createdNodeIds,
      updated_node_ids: [...updatedNodeIds],
      skipped_operations: skippedOperations,
    };
  });
}
