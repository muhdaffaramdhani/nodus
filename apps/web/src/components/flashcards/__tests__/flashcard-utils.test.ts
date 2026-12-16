import { describe, expect, it } from 'vitest';
import type { RawMapNode } from '@/components/map/layout';
import {
  buildFlashcardsFromNodes,
  countKnownFlashcards,
  isEligibleFlashcardDetail,
  shuffleFlashcards,
} from '../flashcard-utils';

function makeNode(overrides: Partial<RawMapNode> & Pick<RawMapNode, 'id' | 'label'>): RawMapNode {
  return {
    parent_id: null,
    detail: 'Penjelasan standar',
    level: 0,
    ...overrides,
  };
}

describe('flashcard-utils', () => {
  it('melewati simpul dengan detail kosong atau "tidak disebutkan dalam materi"', () => {
    expect(isEligibleFlashcardDetail('')).toBe(false);
    expect(isEligibleFlashcardDetail('   ')).toBe(false);
    expect(isEligibleFlashcardDetail('Tidak disebutkan dalam materi')).toBe(false);
    expect(isEligibleFlashcardDetail('  tidak disebutkan dalam materi  ')).toBe(false);
    expect(isEligibleFlashcardDetail('Mitokondria menghasilkan ATP')).toBe(true);
  });

  it('menyusun flashcard dari seluruh peta dan melewati simpul tidak memenuhi syarat', () => {
    const nodes: RawMapNode[] = [
      makeNode({ id: 'n1', label: 'Sel', detail: 'Unit dasar kehidupan' }),
      makeNode({
        id: 'n2',
        parent_id: 'n1',
        label: 'Ribosom',
        detail: 'tidak disebutkan dalam materi',
        level: 1,
      }),
      makeNode({ id: 'n3', parent_id: 'n1', label: 'Nukleus', detail: '   ', level: 1 }),
      makeNode({
        id: 'n4',
        parent_id: 'n1',
        label: 'Mitokondria',
        detail: ' Organel penghasil energi ',
        level: 1,
      }),
    ];

    const cards = buildFlashcardsFromNodes(nodes);
    expect(cards).toEqual([
      { nodeId: 'n1', front: 'Sel', back: 'Unit dasar kehidupan' },
      { nodeId: 'n4', front: 'Mitokondria', back: 'Organel penghasil energi' },
    ]);
  });

  it('menyusun flashcard khusus subtree simpul terpilih', () => {
    const nodes: RawMapNode[] = [
      makeNode({ id: 'root', label: 'Biologi', detail: 'Ilmu hayat' }),
      makeNode({ id: 'a', parent_id: 'root', label: 'Sel', detail: 'Unit dasar', level: 1 }),
      makeNode({ id: 'a1', parent_id: 'a', label: 'Membran', detail: 'Pelindung sel', level: 2 }),
      makeNode({
        id: 'b',
        parent_id: 'root',
        label: 'Ekologi',
        detail: 'Ilmu ekosistem',
        level: 1,
      }),
    ];

    const cards = buildFlashcardsFromNodes(nodes, 'a');
    expect(cards).toEqual([
      { nodeId: 'a', front: 'Sel', back: 'Unit dasar' },
      { nodeId: 'a1', front: 'Membran', back: 'Pelindung sel' },
    ]);

    expect(buildFlashcardsFromNodes(nodes, 'missing-id')).toEqual([]);
  });

  it('mengacak urutan tanpa memodifikasi array asal dan menghitung progres hafal', () => {
    const original = [
      { nodeId: '1', front: 'A', back: '1' },
      { nodeId: '2', front: 'B', back: '2' },
      { nodeId: '3', front: 'C', back: '3' },
    ];
    const shuffled = shuffleFlashcards(original, () => 0);
    expect(shuffled.map((c) => c.nodeId)).toEqual(['2', '3', '1']);
    expect(original.map((c) => c.nodeId)).toEqual(['1', '2', '3']);

    expect(
      countKnownFlashcards(original, {
        '1': 'known',
        '2': 'learning',
      }),
    ).toEqual({ known: 1, learning: 1, unmarked: 1 });
  });
});
