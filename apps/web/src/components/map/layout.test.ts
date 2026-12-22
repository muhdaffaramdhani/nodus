import { describe, expect, it } from 'vitest';
import { computeCrossEdgeHandles, layoutGraphLeftToRight } from './layout';

describe('computeCrossEdgeHandles', () => {
  it('memilih handle kanan-ke-kiri saat node tujuan di sebelah kanan', () => {
    expect(computeCrossEdgeHandles({ x: 0, y: 0 }, { x: 300, y: 50 })).toEqual({
      sourceHandle: 'source-right',
      targetHandle: 'target-left',
    });
  });

  it('memilih handle kiri-ke-kanan saat node tujuan di sebelah kiri (tanpa menyilang)', () => {
    expect(computeCrossEdgeHandles({ x: 400, y: 100 }, { x: 100, y: 50 })).toEqual({
      sourceHandle: 'source-left',
      targetHandle: 'target-right',
    });
  });

  it('memilih handle atas/bawah saat kedua node berada di kolom yang sama', () => {
    expect(computeCrossEdgeHandles({ x: 200, y: 0 }, { x: 210, y: 120 })).toEqual({
      sourceHandle: 'source-bottom',
      targetHandle: 'target-top',
    });
    expect(computeCrossEdgeHandles({ x: 200, y: 120 }, { x: 210, y: 0 })).toEqual({
      sourceHandle: 'source-top',
      targetHandle: 'target-bottom',
    });
  });
});

describe('layoutGraphLeftToRight', () => {
  it('menempatkan simpul anak dari atas ke bawah sesuai urutan input', () => {
    const result = layoutGraphLeftToRight({
      nodes: [
        { id: 'root', parent_id: null, label: 'Siklus Air', level: 0 },
        { id: 'c1', parent_id: 'root', label: 'Tahap 1: Penguapan', level: 1 },
        { id: 'c2', parent_id: 'root', label: 'Tahap 2: Kondensasi', level: 1 },
        { id: 'c3', parent_id: 'root', label: 'Tahap 3: Presipitasi', level: 1 },
        { id: 'c4', parent_id: 'root', label: 'Rangkuman', level: 1 },
      ],
      links: [],
    });

    const yById = new Map(result.nodes.map((n) => [n.id, n.position.y]));
    expect(yById.get('c1')).toBeLessThan(yById.get('c2')!);
    expect(yById.get('c2')).toBeLessThan(yById.get('c3')!);
    expect(yById.get('c3')).toBeLessThan(yById.get('c4')!);
  });
});
