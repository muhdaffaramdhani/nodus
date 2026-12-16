import type {
  DeleteDocumentPreviewResponse,
  DeletePreviewNodeItem,
  DeletePreviewReparentedItem,
  MergeOperation,
} from '@nodus/shared';

export interface DeletePlanNode {
  id: string;
  parent_id: string | null;
  label: string;
  level: number;
  source_doc_id: string | null;
  source_page: number | null;
  edited_by_user: boolean;
}

export interface DeletePlanNodeSource {
  node_id: string;
  document_id: string;
  page: number;
}

export interface DeletePlanLink {
  id: string;
  from_node: string;
  to_node: string;
}

export interface DeletePlanQuestion {
  id: string;
  node_id: string;
}

export interface DeletePlanPendingDraft {
  id: string;
  document_id: string;
  operations_json: readonly MergeOperation[];
}

export interface NodeSourceReassignment {
  id: string;
  source_doc_id: string | null;
  source_page: number | null;
}

export interface NodeHierarchyUpdate {
  id: string;
  parent_id: string | null;
  level: number;
}

export interface DocumentDeletePlan {
  preview: DeleteDocumentPreviewResponse;
  deleteNodeIds: string[];
  retainNodeIds: string[];
  sourceReassignments: NodeSourceReassignment[];
  hierarchyUpdates: NodeHierarchyUpdate[];
  deleteQuestionIds: string[];
  invalidatedOtherDraftIds: string[];
}

function draftReferencesAnyNode(
  operations: readonly MergeOperation[],
  nodeIds: ReadonlySet<string>,
): boolean {
  for (const op of operations) {
    if (op.type === 'add_node' && nodeIds.has(op.parent_id)) {
      return true;
    }
    if (op.type === 'add_link' && (nodeIds.has(op.from) || nodeIds.has(op.to))) {
      return true;
    }
    if (op.type === 'extend_detail' && nodeIds.has(op.node_id)) {
      return true;
    }
    if (op.type === 'merge_into' && nodeIds.has(op.target_node_id)) {
      return true;
    }
  }
  return false;
}

/**
 * Menghitung rencana penghapusan dokumen sesuai D-005 & D-019:
 * - Simpul dihapus jika tidak diedit pengguna dan hanya bersumber dari dokumen ini.
 * - Pengecualian akar: selama masih ada simpul lain yang bertahan, akar dipertahankan.
 * - Anak yang bertahan dari simpul terhapus disambungkan ke leluhur terdekat yang bertahan
 *   dan level seluruh subtree dihitung ulang.
 */
export function buildDocumentDeletePlan(input: {
  documentId: string;
  fileName: string;
  nodes: readonly DeletePlanNode[];
  nodeSources: readonly DeletePlanNodeSource[];
  links: readonly DeletePlanLink[];
  questions: readonly DeletePlanQuestion[];
  pendingDrafts: readonly DeletePlanPendingDraft[];
}): DocumentDeletePlan {
  const { documentId, fileName, nodes, nodeSources, links, questions, pendingDrafts } = input;

  const sourcesByNodeId = new Map<string, DeletePlanNodeSource[]>();
  for (const src of nodeSources) {
    const list = sourcesByNodeId.get(src.node_id);
    if (list) {
      list.push(src);
    } else {
      sourcesByNodeId.set(src.node_id, [src]);
    }
  }

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const otherSourcesByNodeId = new Map<string, DeletePlanNodeSource[]>();
  const hasDocSourceByNodeId = new Map<string, boolean>();
  const candidateDeleteIds = new Set<string>();

  for (const node of nodes) {
    const allSources = sourcesByNodeId.get(node.id) ?? [];
    const otherSources = allSources.filter((s) => s.document_id !== documentId);
    const hasDeletedDocSource =
      node.source_doc_id === documentId || allSources.some((s) => s.document_id === documentId);

    otherSourcesByNodeId.set(node.id, otherSources);
    hasDocSourceByNodeId.set(node.id, hasDeletedDocSource);

    if (!node.edited_by_user && otherSources.length === 0 && hasDeletedDocSource) {
      candidateDeleteIds.add(node.id);
    }
  }

  // Pengecualian root: jika masih ada simpul non-root yang bertahan, root dipertahankan
  const hasSurvivingNonRoot = nodes.some(
    (n) => n.parent_id !== null && !candidateDeleteIds.has(n.id),
  );

  const deleteSet = new Set<string>();
  const retainedAsRootIds = new Set<string>();

  for (const node of nodes) {
    if (!candidateDeleteIds.has(node.id)) {
      continue;
    }
    if (node.parent_id === null && hasSurvivingNonRoot) {
      retainedAsRootIds.add(node.id);
    } else {
      deleteSet.add(node.id);
    }
  }

  const nodesToDelete: DeletePreviewNodeItem[] = [];
  const nodesToRetain: DeletePreviewNodeItem[] = [];
  const retainNodeIds: string[] = [];
  const sourceReassignments: NodeSourceReassignment[] = [];
  let extendDetailCaveat = false;

  for (const node of nodes) {
    if (deleteSet.has(node.id)) {
      nodesToDelete.push({ id: node.id, label: node.label, reason: 'unique_to_document' });
      continue;
    }

    retainNodeIds.push(node.id);
    const otherSources = otherSourcesByNodeId.get(node.id) ?? [];
    const hasDocSource = hasDocSourceByNodeId.get(node.id) ?? false;

    if (node.source_doc_id === documentId && otherSources.length > 0) {
      const primary = otherSources[0];
      if (primary) {
        sourceReassignments.push({
          id: node.id,
          source_doc_id: primary.document_id,
          source_page: primary.page,
        });
      }
    }

    if (retainedAsRootIds.has(node.id)) {
      nodesToRetain.push({ id: node.id, label: node.label, reason: 'retained_as_root' });
      extendDetailCaveat = true;
    } else if (hasDocSource && node.edited_by_user) {
      nodesToRetain.push({ id: node.id, label: node.label, reason: 'edited_by_user' });
      extendDetailCaveat = true;
    } else if (hasDocSource && otherSources.length > 0) {
      nodesToRetain.push({ id: node.id, label: node.label, reason: 'merged_multi_source' });
      extendDetailCaveat = true;
    }
  }

  // Hitung parent baru untuk simpul bertahan yang induknya terhapus, lalu hitung ulang level subtree
  const survivingNodes = nodes.filter((n) => !deleteSet.has(n.id));
  const newParentById = new Map<string, string | null>();
  const childrenByNewParent = new Map<string | null, DeletePlanNode[]>();
  const nodesToReparent: DeletePreviewReparentedItem[] = [];

  for (const node of survivingNodes) {
    let resolvedParent = node.parent_id;
    while (resolvedParent !== null && deleteSet.has(resolvedParent)) {
      resolvedParent = nodeById.get(resolvedParent)?.parent_id ?? null;
    }

    newParentById.set(node.id, resolvedParent);
    const bucket = childrenByNewParent.get(resolvedParent);
    if (bucket) {
      bucket.push(node);
    } else {
      childrenByNewParent.set(resolvedParent, [node]);
    }

    if (resolvedParent !== node.parent_id) {
      nodesToReparent.push({
        id: node.id,
        label: node.label,
        new_parent_id: resolvedParent,
        new_parent_label: resolvedParent ? (nodeById.get(resolvedParent)?.label ?? null) : null,
      });
    }
  }

  // BFS dari root bertahan untuk menghitung ulang level seluruh subtree
  const newLevelById = new Map<string, number>();
  const queue: Array<{ id: string; level: number }> = [];
  for (const rootChild of childrenByNewParent.get(null) ?? []) {
    queue.push({ id: rootChild.id, level: 0 });
  }
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || newLevelById.has(current.id)) {
      continue;
    }
    newLevelById.set(current.id, current.level);
    for (const child of childrenByNewParent.get(current.id) ?? []) {
      queue.push({ id: child.id, level: current.level + 1 });
    }
  }

  const hierarchyUpdates: NodeHierarchyUpdate[] = [];
  for (const node of survivingNodes) {
    const nextParent = newParentById.get(node.id) ?? null;
    const nextLevel = newLevelById.get(node.id) ?? node.level;
    if (nextParent !== node.parent_id || nextLevel !== node.level) {
      hierarchyUpdates.push({
        id: node.id,
        parent_id: nextParent,
        level: nextLevel,
      });
    }
  }

  const linksToDeleteCount = links.filter(
    (l) => deleteSet.has(l.from_node) || deleteSet.has(l.to_node),
  ).length;

  const deleteQuestionIds = questions.filter((q) => deleteSet.has(q.node_id)).map((q) => q.id);

  const hasPendingDraft = pendingDrafts.some((d) => d.document_id === documentId);
  const invalidatedOtherDraftIds = pendingDrafts
    .filter(
      (d) => d.document_id !== documentId && draftReferencesAnyNode(d.operations_json, deleteSet),
    )
    .map((d) => d.id);

  return {
    preview: {
      document_id: documentId,
      file_name: fileName,
      has_pending_draft: hasPendingDraft,
      affected_other_drafts_count: invalidatedOtherDraftIds.length,
      nodes_to_delete: nodesToDelete,
      nodes_to_retain: nodesToRetain,
      nodes_to_reparent: nodesToReparent,
      links_to_delete_count: linksToDeleteCount,
      questions_to_delete_count: deleteQuestionIds.length,
      extend_detail_caveat: extendDetailCaveat,
    },
    deleteNodeIds: [...deleteSet],
    retainNodeIds,
    sourceReassignments,
    hierarchyUpdates,
    deleteQuestionIds,
    invalidatedOtherDraftIds,
  };
}
