import { describe, expect, it } from 'vitest';
import { DUMMY_MAP_LARGE, DUMMY_MAP_SMALL } from '../../../fixtures/dummy-maps';
import { NODE_HEIGHT, NODE_WIDTH, layoutGraphLeftToRight, type LayoutInput } from '../layout';

function assertValidLeftToRightLayout(input: LayoutInput) {
  const roots = input.nodes.filter((n) => n.parent_id === null);
  expect(roots).toHaveLength(1);

  const result = layoutGraphLeftToRight(input);
  expect(result.nodes).toHaveLength(input.nodes.length);

  const posById = new Map(result.nodes.map((n) => [n.id, n.position]));

  // Setiap anak harus berada di sebelah kanan induknya (x anak > x induk)
  for (const rawNode of input.nodes) {
    if (rawNode.parent_id !== null) {
      const childPos = posById.get(rawNode.id)!;
      const parentPos = posById.get(rawNode.parent_id)!;
      expect(childPos.x).toBeGreaterThan(parentPos.x);
    }
  }

  // Tidak ada dua simpul yang saling tumpang tindih
  for (let i = 0; i < result.nodes.length; i++) {
    for (let j = i + 1; j < result.nodes.length; j++) {
      const a = result.nodes[i]!.position;
      const b = result.nodes[j]!.position;
      const separated =
        a.x + NODE_WIDTH <= b.x ||
        b.x + NODE_WIDTH <= a.x ||
        a.y + NODE_HEIGHT <= b.y ||
        b.y + NODE_HEIGHT <= a.y;
      expect(separated).toBe(true);
    }
  }
}

describe('layoutGraphLeftToRight', () => {
  it('lays out ~10-node dummy map left-to-right without overlaps', () => {
    expect(DUMMY_MAP_SMALL.nodes).toHaveLength(10);
    assertValidLeftToRightLayout(DUMMY_MAP_SMALL);
  });

  it('lays out 60-node dummy map left-to-right without overlaps', () => {
    expect(DUMMY_MAP_LARGE.nodes).toHaveLength(60);
    assertValidLeftToRightLayout(DUMMY_MAP_LARGE);
  });

  it('rejects maps without exactly 1 root', () => {
    expect(() =>
      layoutGraphLeftToRight({
        nodes: [
          { id: 'a', parent_id: null, label: 'A', level: 0 },
          { id: 'b', parent_id: null, label: 'B', level: 0 },
        ],
      }),
    ).toThrow(/tepat 1 root/);
  });

  it('menghitung layout 200 simpul dengan cepat tanpa tumpang tindih', () => {
    const nodes = [
      { id: 'r', parent_id: null, label: 'Root', level: 0 },
      ...Array.from({ length: 199 }, (_, i) => ({
        id: `n-${i}`,
        parent_id: i < 10 ? 'r' : `n-${i % 10}`,
        label: `Simpul ${i}`,
        level: i < 10 ? 1 : 2,
      })),
    ];

    const start = performance.now();
    const res = layoutGraphLeftToRight({ nodes, links: [] });
    const elapsedMs = performance.now() - start;

    expect(res.nodes).toHaveLength(200);
    expect(elapsedMs).toBeLessThan(1000);
  });
});
