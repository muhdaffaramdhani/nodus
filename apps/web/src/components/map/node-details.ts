import type { RawMapLink, RawMapNode } from './layout';

export interface RelatedConceptItem {
  linkId: string;
  node: RawMapNode;
  linkLabel: string;
}

export interface SourceDocumentInfo {
  id: string;
  file_name: string;
  file_type: string;
}

/** Mengembalikan daftar ID leluhur dari root hingga induk langsung (tidak termasuk `targetId`). */
export function getAncestorIds(
  nodeById: ReadonlyMap<string, RawMapNode>,
  targetId: string,
): string[] {
  const result: string[] = [];
  const visited = new Set<string>([targetId]);
  let cursor = nodeById.get(targetId)?.parent_id ?? null;

  while (cursor !== null && !visited.has(cursor)) {
    visited.add(cursor);
    const parentNode = nodeById.get(cursor);
    if (!parentNode) {
      break;
    }
    result.push(parentNode.id);
    cursor = parentNode.parent_id;
  }

  result.reverse();
  return result;
}

/** Mengembalikan daftar simpul leluhur berurutan dari root hingga induk langsung untuk breadcrumb. */
export function getAncestorChain(
  nodeById: ReadonlyMap<string, RawMapNode>,
  targetId: string,
): RawMapNode[] {
  return getAncestorIds(nodeById, targetId)
    .map((id) => nodeById.get(id))
    .filter((node): node is RawMapNode => node !== undefined);
}

/** Mengembalikan daftar sub-konsep (anak langsung) dari simpul `targetId`. */
export function getChildNodes(nodes: readonly RawMapNode[], targetId: string): RawMapNode[] {
  return nodes.filter((node) => node.parent_id === targetId);
}

/** Mengembalikan daftar konsep terkait dari `links` lintas cabang untuk simpul `targetId`. */
export function getRelatedNodes(
  nodeById: ReadonlyMap<string, RawMapNode>,
  links: readonly RawMapLink[],
  targetId: string,
): RelatedConceptItem[] {
  const seen = new Set<string>();
  const items: RelatedConceptItem[] = [];

  for (const link of links) {
    let otherId: string | null = null;
    if (link.from_node === targetId) {
      otherId = link.to_node;
    } else if (link.to_node === targetId) {
      otherId = link.from_node;
    }

    if (!otherId || otherId === targetId || seen.has(otherId)) {
      continue;
    }

    const otherNode = nodeById.get(otherId);
    if (!otherNode) {
      continue;
    }

    seen.add(otherId);
    items.push({
      linkId: link.id,
      node: otherNode,
      linkLabel: link.label,
    });
  }

  return items;
}

/**
 * Menghitung `collapsedIds` dan `detailLevel` baru agar simpul tujuan `targetId`
 * terlihat di kanvas: membuka semua leluhur yang sedang collapsed secara permanen
 * dan menaikkan `detailLevel` hanya sejauh yang diperlukan (`targetNode.level`).
 */
export function computeRevealUpdate(
  nodeById: ReadonlyMap<string, RawMapNode>,
  targetId: string,
  currentCollapsedIds: ReadonlySet<string>,
  currentDetailLevel: number,
): { nextCollapsedIds: Set<string>; nextDetailLevel: number } {
  const targetNode = nodeById.get(targetId);
  const nextCollapsedIds = new Set(currentCollapsedIds);

  if (!targetNode) {
    return { nextCollapsedIds, nextDetailLevel: currentDetailLevel };
  }

  const ancestorIds = getAncestorIds(nodeById, targetId);
  for (const ancestorId of ancestorIds) {
    nextCollapsedIds.delete(ancestorId);
  }

  const nextDetailLevel = Math.max(currentDetailLevel, targetNode.level);
  return { nextCollapsedIds, nextDetailLevel };
}

/** Memformat label sumber dokumen dan halaman/slide sesuai jenis berkas. */
export function formatSourceCitation(
  doc: SourceDocumentInfo | undefined,
  sourcePage: number | null | undefined,
): string {
  const hasPage = typeof sourcePage === 'number' && sourcePage > 0;

  if (!doc) {
    return hasPage ? `Halaman ${sourcePage}` : 'Sumber tidak diketahui';
  }

  if (!hasPage) {
    return doc.file_name;
  }

  switch (doc.file_type) {
    case 'pptx':
      return `${doc.file_name}, slide ${sourcePage}`;
    case 'txt':
    case 'docx':
      return `${doc.file_name}, hlm ± ${sourcePage}`;
    case 'pdf':
      return `${doc.file_name}, hlm ${sourcePage}`;
    case 'image':
      return doc.file_name;
    default:
      return `${doc.file_name}, hlm ${sourcePage}`;
  }
}
