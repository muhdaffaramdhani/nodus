import { describe, expect, it } from 'vitest';
import { layoutGraphLeftToRight } from './layout';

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
