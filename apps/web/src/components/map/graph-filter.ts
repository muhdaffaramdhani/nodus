import type { LayoutInput, RawMapLink, RawMapNode } from './layout';

export interface GraphIndex {
  nodeById: ReadonlyMap<string, RawMapNode>;
  childrenById: ReadonlyMap<string, readonly string[]>;
  descendantCountById: ReadonlyMap<string, number>;
  rootId: string | null;
  maxLevel: number;
}

export interface FilterOptions {
  collapsedIds: ReadonlySet<string>;
  detailLevel: number;
  searchQuery: string;
  highlightedNodeIds?: ReadonlySet<string>;
}

export interface FilteredGraphResult {
  visibleNodes: RawMapNode[];
  visibleLinks: RawMapLink[];
  /** Jumlah total keturunan tersembunyi (karena collapse atau batas level detail) per ID simpul tampak. */
  hiddenDescendantsById: ReadonlyMap<string, number>;
  /** Daftar ID simpul yang cocok dengan query pencarian, dalam urutan kemunculan di input. */
  matchedIds: string[];
  /** Daftar ID simpul sorotan kuis yang masih ada di graf saat ini (simpul terhapus diabaikan). */
  visibleHighlightedIds: string[];
  /** True jika pencarian sedang aktif. */
  hasActiveSearch: boolean;
}

/** Normalisasi teks agar pencarian tidak peka huruf besar-kecil maupun aksen/diakritik. */
export function normalizeSearchText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function buildGraphIndex(nodes: readonly RawMapNode[]): GraphIndex {
  const nodeById = new Map<string, RawMapNode>();
  const childrenMutable = new Map<string, string[]>();
  let rootId: string | null = null;
  let maxLevel = 0;

  for (const node of nodes) {
    nodeById.set(node.id, node);
    childrenMutable.set(node.id, []);
    if (node.parent_id === null) {
      rootId = node.id;
    }
    if (node.level > maxLevel) {
      maxLevel = node.level;
    }
  }

  for (const node of nodes) {
    if (node.parent_id !== null) {
      const siblings = childrenMutable.get(node.parent_id);
      if (siblings) {
        siblings.push(node.id);
      }
    }
  }

  const descendantCountById = new Map<string, number>();
  const countDescendants = (id: string): number => {
    const cached = descendantCountById.get(id);
    if (cached !== undefined) {
      return cached;
    }
    const children = childrenMutable.get(id) ?? [];
    let total = 0;
    for (const childId of children) {
      total += 1 + countDescendants(childId);
    }
    descendantCountById.set(id, total);
    return total;
  };

  for (const node of nodes) {
    countDescendants(node.id);
  }

  return {
    nodeById,
    childrenById: childrenMutable,
    descendantCountById,
    rootId,
    maxLevel,
  };
}

export function findSearchMatches(nodes: readonly RawMapNode[], query: string): string[] {
  const normalizedQuery = normalizeSearchText(query);
  if (normalizedQuery.length === 0) {
    return [];
  }

  const matches: string[] = [];
  for (const node of nodes) {
    const labelMatch = normalizeSearchText(node.label).includes(normalizedQuery);
    const detailMatch =
      node.detail !== undefined && normalizeSearchText(node.detail).includes(normalizedQuery);
    if (labelMatch || detailMatch) {
      matches.push(node.id);
    }
  }
  return matches;
}

export function getCollapsibleNodeIds(index: GraphIndex, includeRoot = false): string[] {
  const result: string[] = [];
  for (const [id, node] of index.nodeById) {
    if (!includeRoot && node.parent_id === null) {
      continue;
    }
    const children = index.childrenById.get(id);
    if (children && children.length > 0) {
      result.push(id);
    }
  }
  return result;
}

/**
 * Menyaring simpul & link yang tampak serta menghitung jumlah keturunan tersembunyi
 * (baik karena simpul di-collapse maupun karena melewati batas `detailLevel`).
 *
 * Jika `searchQuery` tidak kosong dan ada simpul yang cocok, seluruh leluhur dari simpul
 * yang cocok dibuka sementara (di atas `collapsedIds` dan `detailLevel`) tanpa mengubah state asal.
 */
export function computeVisibleGraph(
  input: LayoutInput,
  index: GraphIndex,
  options: FilterOptions,
): FilteredGraphResult {
  const hasActiveSearch = normalizeSearchText(options.searchQuery).length > 0;
  const matchedIds = hasActiveSearch ? findSearchMatches(input.nodes, options.searchQuery) : [];

  const visibleHighlightedIds: string[] = [];
  if (options.highlightedNodeIds) {
    for (const id of options.highlightedNodeIds) {
      if (index.nodeById.has(id)) {
        visibleHighlightedIds.push(id);
      }
    }
  }

  const forcedVisibleIds = new Set<string>();
  const addAncestorsToForced = (targetId: string) => {
    let cursor: string | null = targetId;
    while (cursor !== null) {
      if (forcedVisibleIds.has(cursor)) {
        break;
      }
      forcedVisibleIds.add(cursor);
      cursor = index.nodeById.get(cursor)?.parent_id ?? null;
    }
  };

  for (const matchId of matchedIds) {
    addAncestorsToForced(matchId);
  }
  for (const highlightId of visibleHighlightedIds) {
    addAncestorsToForced(highlightId);
  }

  const visibleIdSet = new Set<string>();
  if (index.rootId !== null) {
    const queue: string[] = [index.rootId];
    while (queue.length > 0) {
      const currentId = queue.shift()!;
      const currentNode = index.nodeById.get(currentId);
      if (!currentNode) {
        continue;
      }
      visibleIdSet.add(currentId);

      const children = index.childrenById.get(currentId) ?? [];
      const isCollapsed = options.collapsedIds.has(currentId);

      for (const childId of children) {
        const childNode = index.nodeById.get(childId);
        if (!childNode) {
          continue;
        }
        const isForced = forcedVisibleIds.has(childId);
        const passesCollapse = !isCollapsed;
        const passesDetail = childNode.level <= options.detailLevel;

        if (isForced || (passesCollapse && passesDetail)) {
          queue.push(childId);
        }
      }
    }
  }

  const visibleNodes = input.nodes.filter((n) => visibleIdSet.has(n.id));
  const visibleLinks = (input.links ?? []).filter(
    (link) => visibleIdSet.has(link.from_node) && visibleIdSet.has(link.to_node),
  );

  // Hitung keturunan yang sedang terlihat per simpul untuk memperoleh jumlah keturunan tersembunyi
  const visibleDescendantCount = new Map<string, number>();
  const countVisibleDescendants = (id: string): number => {
    const cached = visibleDescendantCount.get(id);
    if (cached !== undefined) {
      return cached;
    }
    const children = index.childrenById.get(id) ?? [];
    let total = 0;
    for (const childId of children) {
      if (visibleIdSet.has(childId)) {
        total += 1 + countVisibleDescendants(childId);
      }
    }
    visibleDescendantCount.set(id, total);
    return total;
  };

  const hiddenDescendantsById = new Map<string, number>();
  for (const node of visibleNodes) {
    const totalDescendants = index.descendantCountById.get(node.id) ?? 0;
    const shownDescendants = countVisibleDescendants(node.id);
    const hidden = Math.max(0, totalDescendants - shownDescendants);
    if (hidden > 0) {
      hiddenDescendantsById.set(node.id, hidden);
    }
  }

  return {
    visibleNodes,
    visibleLinks,
    hiddenDescendantsById,
    matchedIds,
    visibleHighlightedIds,
    hasActiveSearch,
  };
}
