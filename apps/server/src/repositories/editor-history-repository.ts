import { createHash, randomUUID } from 'node:crypto';
import {
  MAX_MANUAL_NODES_PER_MAP,
  deletedSubtreeSnapshotSchema,
  type BatchPositionsRequest,
  type DeletedSubtreeSnapshot,
  type RestoreSubtreeResponse,
} from '@nodus/shared';
import { and, eq, gt, inArray, isNull, lte } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import {
  deletedSubtrees,
  documents,
  editorOpReceipts,
  links,
  nodeSources,
  nodes,
  sessions,
} from '../db/schema.js';
import type { LinkRow, NodeRow } from './map-repository.js';
import { cleanupDeletedNodesInTransaction } from './node-cleanup.js';
import { collectSubtreeIds } from './node-editor-repository.js';

const TTL_MS = 24 * 60 * 60 * 1000;

export function computeOperationFingerprint(action: string, payload: unknown): string {
  const canonical = JSON.stringify({ action, payload });
  return createHash('sha256').update(canonical).digest('hex');
}

export async function cleanupExpiredHistoryRows(
  tx: AppDatabase,
  userId: string,
  sessionId: string,
): Promise<void> {
  const now = new Date();
  await Promise.all([
    tx
      .delete(deletedSubtrees)
      .where(
        and(
          eq(deletedSubtrees.user_id, userId),
          eq(deletedSubtrees.session_id, sessionId),
          lte(deletedSubtrees.expires_at, now),
        ),
      ),
    tx
      .delete(editorOpReceipts)
      .where(
        and(
          eq(editorOpReceipts.user_id, userId),
          eq(editorOpReceipts.session_id, sessionId),
          lte(editorOpReceipts.expires_at, now),
        ),
      ),
  ]);
}

export async function lockOwnedSessionInTx(
  tx: AppDatabase,
  userId: string,
  sessionId: string,
): Promise<boolean> {
  const rows = await tx
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.user_id, userId)))
    .for('update')
    .limit(1);
  return rows.length > 0;
}

export type ReceiptCheckResult =
  { kind: 'none' } | { kind: 'mismatch' } | { kind: 'hit'; result: Record<string, unknown> };

export async function checkEditorReceiptInTx(
  tx: AppDatabase,
  params: { userId: string; sessionId: string; opId: string; fingerprint: string },
): Promise<ReceiptCheckResult> {
  const now = new Date();
  const rows = await tx
    .select()
    .from(editorOpReceipts)
    .where(
      and(
        eq(editorOpReceipts.user_id, params.userId),
        eq(editorOpReceipts.op_id, params.opId),
        eq(editorOpReceipts.session_id, params.sessionId),
        gt(editorOpReceipts.expires_at, now),
      ),
    )
    .limit(1);

  const existing = rows[0];
  if (!existing) {
    return { kind: 'none' };
  }
  if (existing.fingerprint !== params.fingerprint) {
    return { kind: 'mismatch' };
  }
  return { kind: 'hit', result: existing.result_json };
}

export async function saveEditorReceiptInTx(
  tx: AppDatabase,
  params: {
    userId: string;
    sessionId: string;
    opId: string;
    fingerprint: string;
    result: Record<string, unknown>;
  },
): Promise<void> {
  const expiresAt = new Date(Date.now() + TTL_MS);
  await tx
    .insert(editorOpReceipts)
    .values({
      user_id: params.userId,
      op_id: params.opId,
      session_id: params.sessionId,
      fingerprint: params.fingerprint,
      result_json: params.result,
      expires_at: expiresAt,
    })
    .onConflictDoNothing({
      target: [editorOpReceipts.user_id, editorOpReceipts.op_id],
    });
}

export type DeleteSubtreeWithSnapshotResult =
  | { kind: 'not_found' }
  | { kind: 'is_root' }
  | { kind: 'too_large'; message: string }
  | { kind: 'op_conflict' }
  | { kind: 'deleted'; deletedNodeIds: string[]; deletionId: string };

export async function deleteNodeSubtreeWithSnapshotInTx(
  userId: string,
  db: AppDatabase,
  nodeId: string,
  opId?: string,
): Promise<DeleteSubtreeWithSnapshotResult> {
  return db.transaction(async (tx) => {
    const qtx = tx as unknown as AppDatabase;
    const rows = await tx
      .select({ node: nodes })
      .from(nodes)
      .innerJoin(sessions, eq(nodes.session_id, sessions.id))
      .where(and(eq(nodes.id, nodeId), eq(nodes.user_id, userId), eq(sessions.user_id, userId)))
      .limit(1);

    const target = rows[0]?.node;
    if (!target) {
      // Tetap cek receipt jika node sudah terhapus oleh request pertama dengan op_id sama
      if (opId) {
        const existingReceipt = await tx
          .select()
          .from(editorOpReceipts)
          .where(
            and(
              eq(editorOpReceipts.user_id, userId),
              eq(editorOpReceipts.op_id, opId),
              gt(editorOpReceipts.expires_at, new Date()),
            ),
          )
          .limit(1);
        const rec = existingReceipt[0];
        if (rec) {
          const expectedFp = computeOperationFingerprint('delete_node', { nodeId });
          if (rec.fingerprint !== expectedFp) {
            return { kind: 'op_conflict' };
          }
          const res = rec.result_json as {
            deleted_node_ids?: string[];
            deletion_id?: string;
          };
          if (Array.isArray(res.deleted_node_ids) && typeof res.deletion_id === 'string') {
            return {
              kind: 'deleted',
              deletedNodeIds: res.deleted_node_ids,
              deletionId: res.deletion_id,
            };
          }
        }
      }
      return { kind: 'not_found' };
    }

    if (target.parent_id === null) {
      return { kind: 'is_root' };
    }

    await lockOwnedSessionInTx(qtx, userId, target.session_id);
    await cleanupExpiredHistoryRows(qtx, userId, target.session_id);

    const fingerprint = computeOperationFingerprint('delete_node', { nodeId });
    if (opId) {
      const check = await checkEditorReceiptInTx(qtx, {
        userId,
        sessionId: target.session_id,
        opId,
        fingerprint,
      });
      if (check.kind === 'mismatch') {
        return { kind: 'op_conflict' };
      }
      if (check.kind === 'hit') {
        const res = check.result as { deleted_node_ids: string[]; deletion_id: string };
        return {
          kind: 'deleted',
          deletedNodeIds: res.deleted_node_ids,
          deletionId: res.deletion_id,
        };
      }
    }

    const sessionNodes = await tx
      .select()
      .from(nodes)
      .where(and(eq(nodes.session_id, target.session_id), eq(nodes.user_id, userId)));

    const { subtreeIds } = collectSubtreeIds(sessionNodes, target.id);
    const subtreeSet = new Set(subtreeIds);
    const snapshotNodes = sessionNodes.filter((n) => subtreeSet.has(n.id));

    if (snapshotNodes.length > 250) {
      return {
        kind: 'too_large',
        message: 'Subtree terlalu besar untuk disimpan dalam riwayat undo.',
      };
    }

    const sessionLinks = await tx
      .select()
      .from(links)
      .where(and(eq(links.session_id, target.session_id), eq(links.user_id, userId)));
    const snapshotLinks = sessionLinks.filter(
      (l) => subtreeSet.has(l.from_node) || subtreeSet.has(l.to_node),
    );

    const snapshotSources = await tx
      .select()
      .from(nodeSources)
      .where(
        and(
          eq(nodeSources.session_id, target.session_id),
          eq(nodeSources.user_id, userId),
          inArray(nodeSources.node_id, subtreeIds),
        ),
      );

    const snapshot: DeletedSubtreeSnapshot = {
      nodes: snapshotNodes.map((n) => ({
        id: n.id,
        parent_id: n.parent_id,
        label: n.label,
        detail: n.detail,
        level: n.level,
        source_doc_id: n.source_doc_id,
        source_page: n.source_page,
        edited_by_user: n.edited_by_user,
        pos_x: n.pos_x,
        pos_y: n.pos_y,
      })),
      links: snapshotLinks.map((l) => ({
        id: l.id,
        from_node: l.from_node,
        to_node: l.to_node,
        label: l.label,
      })),
      node_sources: snapshotSources.map((s) => ({
        id: s.id,
        node_id: s.node_id,
        document_id: s.document_id,
        page: s.page,
      })),
    };

    const deletionId = randomUUID();
    await tx.insert(deletedSubtrees).values({
      id: deletionId,
      user_id: userId,
      session_id: target.session_id,
      root_node_id: target.id,
      snapshot_json: snapshot,
      restored_at: null,
      expires_at: new Date(Date.now() + TTL_MS),
    });

    await cleanupDeletedNodesInTransaction(qtx, {
      userId,
      sessionId: target.session_id,
      deleteNodeIds: subtreeIds,
    });

    if (opId) {
      await saveEditorReceiptInTx(qtx, {
        userId,
        sessionId: target.session_id,
        opId,
        fingerprint,
        result: {
          ok: true,
          deleted_node_ids: subtreeIds,
          deletion_id: deletionId,
        },
      });
    }

    return { kind: 'deleted', deletedNodeIds: subtreeIds, deletionId };
  });
}

export type RestoreSubtreeTxResult =
  | { kind: 'not_found'; message: string }
  | { kind: 'conflict'; message: string }
  | { kind: 'limit_reached'; message: string }
  | { kind: 'ok'; response: RestoreSubtreeResponse };

export async function restoreSubtreeInTransaction(
  userId: string,
  db: AppDatabase,
  input: { sessionId: string; deletionId: string; opId: string },
): Promise<RestoreSubtreeTxResult> {
  return db
    .transaction<RestoreSubtreeTxResult>(async (tx) => {
      const qtx = tx as unknown as AppDatabase;
      const owned = await lockOwnedSessionInTx(qtx, userId, input.sessionId);
      if (!owned) {
        return { kind: 'not_found', message: 'Sesi tidak ditemukan' };
      }

      const fingerprint = computeOperationFingerprint('restore_subtree', {
        deletionId: input.deletionId,
      });
      const receipt = await checkEditorReceiptInTx(qtx, {
        userId,
        sessionId: input.sessionId,
        opId: input.opId,
        fingerprint,
      });
      if (receipt.kind === 'mismatch') {
        return {
          kind: 'conflict',
          message: 'op_id sudah dipakai untuk operasi pemulihan yang berbeda.',
        };
      }
      if (receipt.kind === 'hit') {
        return { kind: 'ok', response: receipt.result as RestoreSubtreeResponse };
      }

      const now = new Date();
      const claimed = await tx
        .update(deletedSubtrees)
        .set({ restored_at: now })
        .where(
          and(
            eq(deletedSubtrees.id, input.deletionId),
            eq(deletedSubtrees.user_id, userId),
            eq(deletedSubtrees.session_id, input.sessionId),
            isNull(deletedSubtrees.restored_at),
            gt(deletedSubtrees.expires_at, now),
          ),
        )
        .returning();

      const row = claimed[0];
      if (!row) {
        const existing = await tx
          .select()
          .from(deletedSubtrees)
          .where(
            and(
              eq(deletedSubtrees.id, input.deletionId),
              eq(deletedSubtrees.user_id, userId),
              eq(deletedSubtrees.session_id, input.sessionId),
            ),
          )
          .limit(1);

        await cleanupExpiredHistoryRows(qtx, userId, input.sessionId);

        const found = existing[0];
        if (!found) {
          return { kind: 'not_found', message: 'Snapshot penghapusan tidak ditemukan.' };
        }
        if (found.restored_at !== null) {
          return { kind: 'conflict', message: 'Snapshot penghapusan ini sudah dipulihkan.' };
        }
        return { kind: 'conflict', message: 'Snapshot penghapusan sudah kedaluwarsa.' };
      }

      await cleanupExpiredHistoryRows(qtx, userId, input.sessionId);

      const parsedSnapshot = deletedSubtreeSnapshotSchema.safeParse(row.snapshot_json);
      if (!parsedSnapshot.success) {
        throw new Error('Snapshot penghapusan tidak valid');
      }
      const snapshot = parsedSnapshot.data;

      const existingNodes = await tx
        .select()
        .from(nodes)
        .where(and(eq(nodes.session_id, input.sessionId), eq(nodes.user_id, userId)));

      if (existingNodes.length + snapshot.nodes.length > MAX_MANUAL_NODES_PER_MAP) {
        throw new RestoreConflictError(
          'limit_reached',
          `Tidak dapat memulihkan karena melebihi batas ${MAX_MANUAL_NODES_PER_MAP} simpul.`,
        );
      }

      const existingNodeIdSet = new Set(existingNodes.map((n) => n.id));
      for (const n of snapshot.nodes) {
        if (existingNodeIdSet.has(n.id)) {
          throw new RestoreConflictError(
            'conflict',
            'ID simpul pada snapshot bertabrakan dengan simpul yang sudah ada.',
          );
        }
      }

      const snapshotNodeIdSet = new Set(snapshot.nodes.map((n) => n.id));
      for (const n of snapshot.nodes) {
        if (
          n.parent_id !== null &&
          !snapshotNodeIdSet.has(n.parent_id) &&
          !existingNodeIdSet.has(n.parent_id)
        ) {
          throw new RestoreConflictError(
            'conflict',
            'Simpul induk dari subtree yang akan dipulihkan sudah tidak ada.',
          );
        }
      }

      const sessionDocs = await tx
        .select({ id: documents.id })
        .from(documents)
        .where(and(eq(documents.session_id, input.sessionId), eq(documents.user_id, userId)));
      const existingDocIdSet = new Set(sessionDocs.map((d) => d.id));

      let skippedSourceCount = 0;
      const nodesToInsert: Array<typeof nodes.$inferInsert> = snapshot.nodes.map((n) => {
        const hasMissingDoc = n.source_doc_id !== null && !existingDocIdSet.has(n.source_doc_id);
        if (hasMissingDoc) {
          skippedSourceCount += 1;
        }
        return {
          id: n.id,
          user_id: userId,
          session_id: input.sessionId,
          parent_id: n.parent_id,
          label: n.label,
          detail: n.detail,
          level: n.level,
          source_doc_id: hasMissingDoc ? null : n.source_doc_id,
          source_page: hasMissingDoc ? null : n.source_page,
          edited_by_user: n.edited_by_user,
          pos_x: n.pos_x,
          pos_y: n.pos_y,
        };
      });

      await tx.insert(nodes).values(nodesToInsert);

      const allRestoredNodeIdSet = new Set([...existingNodeIdSet, ...snapshotNodeIdSet]);
      const validLinks = snapshot.links.filter(
        (l) => allRestoredNodeIdSet.has(l.from_node) && allRestoredNodeIdSet.has(l.to_node),
      );
      if (validLinks.length > 0) {
        await tx
          .insert(links)
          .values(
            validLinks.map((l) => ({
              id: l.id,
              user_id: userId,
              session_id: input.sessionId,
              from_node: l.from_node,
              to_node: l.to_node,
              label: l.label,
            })),
          )
          .onConflictDoNothing({
            target: [links.session_id, links.from_node, links.to_node],
          });
      }

      const validSources = snapshot.node_sources.filter((s) => {
        const docOk = existingDocIdSet.has(s.document_id);
        if (!docOk) {
          skippedSourceCount += 1;
        }
        return docOk && allRestoredNodeIdSet.has(s.node_id);
      });
      if (validSources.length > 0) {
        await tx
          .insert(nodeSources)
          .values(
            validSources.map((s) => ({
              id: s.id,
              user_id: userId,
              session_id: input.sessionId,
              node_id: s.node_id,
              document_id: s.document_id,
              page: s.page,
            })),
          )
          .onConflictDoNothing({
            target: [nodeSources.node_id, nodeSources.document_id],
          });
      }

      const response: RestoreSubtreeResponse = {
        ok: true,
        restored_node_ids: snapshot.nodes.map((n) => n.id),
        skipped_source_count: skippedSourceCount,
        ...(skippedSourceCount > 0
          ? {
              warning:
                'Sebagian sumber dokumen sudah dihapus; simpul tetap dipulihkan tanpa referensi dokumen tersebut.',
            }
          : {}),
      };

      await saveEditorReceiptInTx(qtx, {
        userId,
        sessionId: input.sessionId,
        opId: input.opId,
        fingerprint,
        result: response as unknown as Record<string, unknown>,
      });

      return { kind: 'ok', response };
    })
    .catch((err: unknown) => {
      if (err instanceof RestoreConflictError) {
        if (err.kind === 'limit_reached') {
          return { kind: 'limit_reached', message: err.message } as const;
        }
        return { kind: 'conflict', message: err.message } as const;
      }
      throw err;
    });
}

class RestoreConflictError extends Error {
  constructor(
    public readonly kind: 'conflict' | 'limit_reached',
    message: string,
  ) {
    super(message);
  }
}

export async function updateBatchPositionsByUser(
  userId: string,
  db: AppDatabase,
  sessionId: string,
  positions: BatchPositionsRequest['positions'],
): Promise<number | null> {
  return db.transaction(async (tx) => {
    const owned = await lockOwnedSessionInTx(tx as unknown as AppDatabase, userId, sessionId);
    if (!owned) {
      return null;
    }

    let updatedCount = 0;
    for (const item of positions) {
      const res = await tx
        .update(nodes)
        .set({ pos_x: item.pos_x, pos_y: item.pos_y })
        .where(
          and(eq(nodes.id, item.id), eq(nodes.session_id, sessionId), eq(nodes.user_id, userId)),
        )
        .returning();
      updatedCount += res.length;
    }
    return updatedCount;
  });
}

export async function createManualNodeIdempotentInTx(
  userId: string,
  db: AppDatabase,
  input: {
    sessionId: string;
    id?: string;
    opId?: string;
    parentId: string;
    label: string;
    detail: string;
    sourceDocId?: string | null;
    sourcePage?: number | null;
    editedByUser?: boolean;
    posX?: number;
    posY?: number;
  },
): Promise<
  | { kind: 'session_not_found' }
  | { kind: 'parent_not_found' }
  | { kind: 'limit_reached'; currentCount: number; limit: number }
  | { kind: 'conflict'; message: string }
  | { kind: 'created'; node: NodeRow }
> {
  return db.transaction(async (tx) => {
    const qtx = tx as unknown as AppDatabase;
    const owned = await lockOwnedSessionInTx(qtx, userId, input.sessionId);
    if (!owned) {
      return { kind: 'session_not_found' };
    }

    const fingerprint = computeOperationFingerprint('create_node', {
      id: input.id ?? null,
      parentId: input.parentId,
      label: input.label,
      detail: input.detail,
    });
    if (input.opId) {
      const check = await checkEditorReceiptInTx(qtx, {
        userId,
        sessionId: input.sessionId,
        opId: input.opId,
        fingerprint,
      });
      if (check.kind === 'mismatch') {
        return { kind: 'conflict', message: 'op_id sudah dipakai untuk operasi berbeda.' };
      }
      if (check.kind === 'hit') {
        const res = check.result as { node: NodeRow };
        return { kind: 'created', node: res.node };
      }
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

    if (input.id && sessionNodes.some((n) => n.id === input.id)) {
      return { kind: 'conflict', message: 'Simpul dengan ID tersebut sudah ada.' };
    }

    const parent = sessionNodes.find((n) => n.id === input.parentId);
    if (!parent) {
      return { kind: 'parent_not_found' };
    }

    const inserted = await tx
      .insert(nodes)
      .values({
        id: input.id ?? randomUUID(),
        user_id: userId,
        session_id: input.sessionId,
        parent_id: parent.id,
        label: input.label,
        detail: input.detail,
        level: parent.level + 1,
        source_doc_id: input.sourceDocId ?? null,
        source_page: input.sourcePage ?? null,
        edited_by_user: input.editedByUser ?? true,
        pos_x: input.posX ?? 0,
        pos_y: input.posY ?? 0,
      })
      .returning();

    const node = inserted[0];
    if (!node) {
      throw new Error('Gagal membuat simpul baru');
    }

    if (input.opId) {
      await saveEditorReceiptInTx(qtx, {
        userId,
        sessionId: input.sessionId,
        opId: input.opId,
        fingerprint,
        result: { node },
      });
    }

    return { kind: 'created', node };
  });
}

export async function createManualLinkIdempotentInTx(
  userId: string,
  db: AppDatabase,
  input: {
    sessionId: string;
    id?: string;
    opId?: string;
    fromNode: string;
    toNode: string;
    label: string;
  },
): Promise<
  | { kind: 'not_found' }
  | { kind: 'parent_child_duplicate' }
  | { kind: 'duplicate'; message: string }
  | { kind: 'created'; link: LinkRow }
> {
  return db.transaction(async (tx) => {
    const qtx = tx as unknown as AppDatabase;
    const owned = await lockOwnedSessionInTx(qtx, userId, input.sessionId);
    if (!owned) {
      return { kind: 'not_found' };
    }

    const fingerprint = computeOperationFingerprint('create_link', {
      id: input.id ?? null,
      fromNode: input.fromNode,
      toNode: input.toNode,
      label: input.label,
    });
    if (input.opId) {
      const check = await checkEditorReceiptInTx(qtx, {
        userId,
        sessionId: input.sessionId,
        opId: input.opId,
        fingerprint,
      });
      if (check.kind === 'mismatch') {
        return { kind: 'duplicate', message: 'op_id sudah dipakai untuk operasi berbeda.' };
      }
      if (check.kind === 'hit') {
        const res = check.result as { link: LinkRow };
        return { kind: 'created', link: res.link };
      }
    }

    const pairNodes = await tx
      .select({ id: nodes.id, parent_id: nodes.parent_id })
      .from(nodes)
      .where(
        and(
          eq(nodes.session_id, input.sessionId),
          eq(nodes.user_id, userId),
          inArray(nodes.id, [input.fromNode, input.toNode]),
        ),
      );

    const from = pairNodes.find((n) => n.id === input.fromNode);
    const to = pairNodes.find((n) => n.id === input.toNode);
    if (!from || !to) {
      return { kind: 'not_found' };
    }

    if (from.parent_id === to.id || to.parent_id === from.id) {
      return { kind: 'parent_child_duplicate' };
    }

    const inserted = await tx
      .insert(links)
      .values({
        id: input.id ?? randomUUID(),
        user_id: userId,
        session_id: input.sessionId,
        from_node: input.fromNode,
        to_node: input.toNode,
        label: input.label,
      })
      .onConflictDoNothing({
        target: [links.session_id, links.from_node, links.to_node],
      })
      .returning();

    const link = inserted[0];
    if (!link) {
      return { kind: 'duplicate', message: 'Hubungan antara kedua simpul ini sudah ada.' };
    }

    if (input.opId) {
      await saveEditorReceiptInTx(qtx, {
        userId,
        sessionId: input.sessionId,
        opId: input.opId,
        fingerprint,
        result: { link },
      });
    }

    return { kind: 'created', link };
  });
}

export async function deleteLinkIdempotentInTx(
  userId: string,
  db: AppDatabase,
  linkId: string,
  opId?: string,
): Promise<'not_found' | 'op_conflict' | 'deleted'> {
  return db.transaction(async (tx) => {
    const qtx = tx as unknown as AppDatabase;
    const rows = await tx
      .select({ link: links })
      .from(links)
      .innerJoin(sessions, eq(links.session_id, sessions.id))
      .where(and(eq(links.id, linkId), eq(links.user_id, userId), eq(sessions.user_id, userId)))
      .limit(1);

    const link = rows[0]?.link;
    if (!link) {
      if (opId) {
        const existingReceipt = await tx
          .select()
          .from(editorOpReceipts)
          .where(
            and(
              eq(editorOpReceipts.user_id, userId),
              eq(editorOpReceipts.op_id, opId),
              gt(editorOpReceipts.expires_at, new Date()),
            ),
          )
          .limit(1);
        const rec = existingReceipt[0];
        if (rec) {
          const expectedFp = computeOperationFingerprint('delete_link', { linkId });
          if (rec.fingerprint !== expectedFp) {
            return 'op_conflict';
          }
          return 'deleted';
        }
      }
      return 'not_found';
    }

    await lockOwnedSessionInTx(qtx, userId, link.session_id);
    const fingerprint = computeOperationFingerprint('delete_link', { linkId });
    if (opId) {
      const check = await checkEditorReceiptInTx(qtx, {
        userId,
        sessionId: link.session_id,
        opId,
        fingerprint,
      });
      if (check.kind === 'mismatch') {
        return 'op_conflict';
      }
      if (check.kind === 'hit') {
        return 'deleted';
      }
    }

    await tx.delete(links).where(and(eq(links.id, linkId), eq(links.user_id, userId)));

    if (opId) {
      await saveEditorReceiptInTx(qtx, {
        userId,
        sessionId: link.session_id,
        opId,
        fingerprint,
        result: { ok: true },
      });
    }

    return 'deleted';
  });
}
