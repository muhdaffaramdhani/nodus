import { describe, expect, it } from 'vitest';
import { DUMMY_MAP_LARGE } from '../../../fixtures/dummy-maps';
import {
  buildGraphIndex,
  computeVisibleGraph,
  findSearchMatches,
  getCollapsibleNodeIds,
  normalizeSearchText,
} from '../graph-filter';
import { layoutGraphLeftToRight, type LayoutInput } from '../layout';

const SAMPLE_TREE: LayoutInput = {
  nodes: [
    {
      id: 'root',
      parent_id: null,
      label: 'Basis Data',
      detail: 'Pengenalan sistem basis data',
      level: 0,
    },
    {
      id: 'n1',
      parent_id: 'root',
      label: 'Normalisasi',
      detail: 'Proses pengurangan redundansi',
      level: 1,
    },
    { id: 'n1a', parent_id: 'n1', label: 'Bentuk Normal 1NF', detail: 'Atribut atomik', level: 2 },
    {
      id: 'n1b',
      parent_id: 'n1',
      label: 'Bentuk Normal 2NF',
      detail: 'Ketergantungan fungsional penuh',
      level: 2,
    },
    {
      id: 'n1b1',
      parent_id: 'n1b',
      label: 'Dependensi Parsial',
      detail: 'Contoh kasus Élan',
      level: 3,
    },
    { id: 'n2', parent_id: 'root', label: 'Transaksi', detail: 'Properti ACID', level: 1 },
    { id: 'n2a', parent_id: 'n2', label: 'Isolasi', detail: 'Tingkat konkurensi', level: 2 },
  ],
  links: [{ id: 'l1', from_node: 'n1b', to_node: 'n2a', label: 'terkait' }],
};

describe('graph-filter', () => {
  it('menghitung jumlah keturunan tersembunyi akibat collapse', () => {
    const index = buildGraphIndex(SAMPLE_TREE.nodes);
    const result = computeVisibleGraph(SAMPLE_TREE, index, {
      collapsedIds: new Set(['n1']),
      detailLevel: index.maxLevel,
      searchQuery: '',
    });

    const visibleIds = result.visibleNodes.map((n) => n.id);
    expect(visibleIds).toEqual(['root', 'n1', 'n2', 'n2a']);
    // n1 memiliki 3 keturunan (n1a, n1b, n1b1); root juga memiliki 3 keturunan tersembunyi
    expect(result.hiddenDescendantsById.get('n1')).toBe(3);
    expect(result.hiddenDescendantsById.get('root')).toBe(3);
    expect(result.hiddenDescendantsById.get('n2')).toBeUndefined();
    // Cross-link dari n1b (tersembunyi) ke n2a (tampak) ikut tersembunyi
    expect(result.visibleLinks).toHaveLength(0);
  });

  it('menghitung jumlah keturunan tersembunyi akibat batas level detail', () => {
    const index = buildGraphIndex(SAMPLE_TREE.nodes);
    const result = computeVisibleGraph(SAMPLE_TREE, index, {
      collapsedIds: new Set(),
      detailLevel: 2,
      searchQuery: '',
    });

    const visibleIds = result.visibleNodes.map((n) => n.id);
    expect(visibleIds).not.toContain('n1b1');
    expect(result.hiddenDescendantsById.get('n1b')).toBe(1);
    expect(result.hiddenDescendantsById.get('n1')).toBe(1);
    expect(result.hiddenDescendantsById.get('root')).toBe(1);
    // Cross-link n1b -> n2a tetap tampil karena keduanya berada di level 2
    expect(result.visibleLinks).toHaveLength(1);
  });

  it('mencocokkan label dan detail tanpa peka huruf besar-kecil maupun aksen', () => {
    expect(normalizeSearchText('Élan Vital')).toBe('elan vital');

    const byAccent = findSearchMatches(SAMPLE_TREE.nodes, 'elan');
    expect(byAccent).toEqual(['n1b1']);

    const byDetail = findSearchMatches(SAMPLE_TREE.nodes, 'acid');
    expect(byDetail).toEqual(['n2']);

    const noMatch = findSearchMatches(SAMPLE_TREE.nodes, 'tidak-ada');
    expect(noMatch).toEqual([]);
  });

  it('membuka leluhur sementara saat pencarian dan kembali semula saat query dihapus', () => {
    const index = buildGraphIndex(SAMPLE_TREE.nodes);
    const collapsed = new Set(['n1']);

    // Saat mencari 'elan' (di n1b1, level 3, di bawah n1 yang collapsed & detailLevel=1)
    const duringSearch = computeVisibleGraph(SAMPLE_TREE, index, {
      collapsedIds: collapsed,
      detailLevel: 1,
      searchQuery: 'elan',
    });

    expect(duringSearch.matchedIds).toEqual(['n1b1']);
    expect(duringSearch.visibleNodes.map((n) => n.id)).toEqual(['root', 'n1', 'n1b', 'n1b1', 'n2']);
    // Sibling n1a (level 2 > detailLevel 1) dan n2a (level 2 > detailLevel 1) tetap tersembunyi
    expect(duringSearch.visibleNodes.map((n) => n.id)).not.toContain('n1a');

    // Setelah query dihapus, state kembali sesuai collapsedIds & detailLevel asal
    const afterClear = computeVisibleGraph(SAMPLE_TREE, index, {
      collapsedIds: collapsed,
      detailLevel: 1,
      searchQuery: '',
    });
    expect(afterClear.visibleNodes.map((n) => n.id)).toEqual(['root', 'n1', 'n2']);
    expect(afterClear.matchedIds).toEqual([]);
  });

  it('menghasilkan daftar simpul yang dapat diciutkan dan tetap valid saat di-layout pada 60 simpul', () => {
    const index = buildGraphIndex(DUMMY_MAP_LARGE.nodes);
    const collapsible = getCollapsibleNodeIds(index, false);
    expect(collapsible.length).toBeGreaterThan(0);
    expect(collapsible).not.toContain(index.rootId);

    const filtered = computeVisibleGraph(DUMMY_MAP_LARGE, index, {
      collapsedIds: new Set(collapsible),
      detailLevel: index.maxLevel,
      searchQuery: '',
    });
    const layout = layoutGraphLeftToRight({
      nodes: filtered.visibleNodes,
      links: filtered.visibleLinks,
    });
    expect(layout.nodes.length).toBe(filtered.visibleNodes.length);
  });

  it('membuka leluhur simpul sorotan kuis secara sementara dan mengabaikan simpul terhapus', () => {
    const index = buildGraphIndex(SAMPLE_TREE.nodes);
    const highlighted = computeVisibleGraph(SAMPLE_TREE, index, {
      collapsedIds: new Set(['n1']),
      detailLevel: 1,
      searchQuery: '',
      highlightedNodeIds: new Set(['n1b1', 'simpul-sudah-terhapus']),
    });

    expect(highlighted.visibleHighlightedIds).toEqual(['n1b1']);
    expect(highlighted.visibleNodes.map((n) => n.id)).toContain('n1b1');
    expect(highlighted.visibleNodes.map((n) => n.id)).toContain('n1b');

    // Setelah sorotan dibersihkan, cabang kembali collapsed/terbatas seperti semula
    const cleared = computeVisibleGraph(SAMPLE_TREE, index, {
      collapsedIds: new Set(['n1']),
      detailLevel: 1,
      searchQuery: '',
    });
    expect(cleared.visibleHighlightedIds).toEqual([]);
    expect(cleared.visibleNodes.map((n) => n.id)).toEqual(['root', 'n1', 'n2']);
  });
});
