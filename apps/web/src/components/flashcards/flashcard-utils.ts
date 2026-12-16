import type { RawMapNode } from '@/components/map/layout';

export interface FlashcardItem {
  nodeId: string;
  front: string;
  back: string;
}

export type FlashcardMark = 'known' | 'learning';

const NOT_MENTIONED_DETAIL = 'tidak disebutkan dalam materi';

export function isEligibleFlashcardDetail(detail: string | null | undefined): boolean {
  const trimmed = (detail ?? '').trim();
  if (trimmed.length === 0) {
    return false;
  }
  return trimmed.toLowerCase() !== NOT_MENTIONED_DETAIL;
}

/**
 * Mengumpulkan daftar simpul pada subtree (termasuk rootNodeId) secara BFS.
 */
function collectSubtreeNodeIds(nodes: readonly RawMapNode[], rootNodeId: string): Set<string> {
  const childrenByParent = new Map<string, string[]>();
  const existingIds = new Set<string>();

  for (const node of nodes) {
    existingIds.add(node.id);
    if (node.parent_id) {
      const list = childrenByParent.get(node.parent_id) ?? [];
      list.push(node.id);
      childrenByParent.set(node.parent_id, list);
    }
  }

  const collected = new Set<string>();
  if (!existingIds.has(rootNodeId)) {
    return collected;
  }

  const queue: string[] = [rootNodeId];
  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || collected.has(current)) {
      continue;
    }
    collected.add(current);
    const children = childrenByParent.get(current) ?? [];
    for (const childId of children) {
      if (!collected.has(childId)) {
        queue.push(childId);
      }
    }
  }

  return collected;
}

/**
 * Menyusun deck flashcard (depan: label, belakang: detail) dari seluruh peta atau subtree.
 * Simpul tanpa detail atau bertanda "tidak disebutkan dalam materi" dilewati.
 */
export function buildFlashcardsFromNodes(
  nodes: readonly RawMapNode[],
  scopeNodeId?: string | null,
): FlashcardItem[] {
  const allowedIds = scopeNodeId ? collectSubtreeNodeIds(nodes, scopeNodeId) : null;
  const cards: FlashcardItem[] = [];

  for (const node of nodes) {
    if (allowedIds && !allowedIds.has(node.id)) {
      continue;
    }
    const detail = (node.detail ?? '').trim();
    if (!isEligibleFlashcardDetail(detail)) {
      continue;
    }
    cards.push({
      nodeId: node.id,
      front: node.label,
      back: detail,
    });
  }

  return cards;
}

/**
 * Mengacak urutan kartu menggunakan Fisher-Yates tanpa mengubah array asal.
 */
export function shuffleFlashcards<T>(
  cards: readonly T[],
  randomFn: () => number = Math.random,
): T[] {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    const temp = copy[i];
    copy[i] = copy[j] as T;
    copy[j] = temp as T;
  }
  return copy;
}

export function countKnownFlashcards(
  cards: readonly FlashcardItem[],
  marks: Readonly<Record<string, FlashcardMark>>,
): { known: number; learning: number; unmarked: number } {
  let known = 0;
  let learning = 0;
  let unmarked = 0;

  for (const card of cards) {
    const mark = marks[card.nodeId];
    if (mark === 'known') {
      known++;
    } else if (mark === 'learning') {
      learning++;
    } else {
      unmarked++;
    }
  }

  return { known, learning, unmarked };
}
