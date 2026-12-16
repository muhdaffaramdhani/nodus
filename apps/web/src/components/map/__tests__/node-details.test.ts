import { describe, expect, it } from 'vitest';
import type { RawMapLink, RawMapNode } from '../layout';
import {
  computeRevealUpdate,
  formatSourceCitation,
  getAncestorChain,
  getAncestorIds,
  getChildNodes,
  getRelatedNodes,
} from '../node-details';

const NODES: RawMapNode[] = [
  {
    id: 'root',
    parent_id: null,
    label: 'Basis Data',
    detail: 'Pengenalan sistem basis data',
    level: 0,
    source_page: 1,
  },
  {
    id: 'n1',
    parent_id: 'root',
    label: 'Normalisasi',
    detail: 'Mengurangi redundansi',
    level: 1,
    source_page: 4,
  },
  {
    id: 'n1a',
    parent_id: 'n1',
    label: 'Bentuk Normal 1NF',
    detail: 'Nilai atomik',
    level: 2,
    source_page: 5,
  },
  {
    id: 'n1a1',
    parent_id: 'n1a',
    label: 'Dependensi Fungsional',
    detail: 'Tidak disebutkan dalam materi',
    level: 3,
    source_page: 6,
  },
  {
    id: 'n2',
    parent_id: 'root',
    label: 'Model Relasional',
    detail: 'Tabel dan relasi',
    level: 1,
    source_page: 2,
  },
];

const LINKS: RawMapLink[] = [
  { id: 'l1', from_node: 'n1', to_node: 'n2', label: 'berkaitan dengan' },
];

function makeMap(nodes: readonly RawMapNode[]) {
  return new Map(nodes.map((n) => [n.id, n]));
}

describe('node-details', () => {
  it('membangun jalur leluhur dan breadcrumb dari root hingga induk langsung', () => {
    const map = makeMap(NODES);
    expect(getAncestorIds(map, 'n1a1')).toEqual(['root', 'n1', 'n1a']);
    expect(getAncestorChain(map, 'n1a1').map((n) => n.label)).toEqual([
      'Basis Data',
      'Normalisasi',
      'Bentuk Normal 1NF',
    ]);
    expect(getAncestorIds(map, 'root')).toEqual([]);
  });

  it('mengambil sub-konsep langsung dan konsep terkait dua arah', () => {
    const map = makeMap(NODES);
    expect(getChildNodes(NODES, 'n1').map((n) => n.id)).toEqual(['n1a']);
    expect(
      getRelatedNodes(map, LINKS, 'n1').map((r) => ({ id: r.node.id, label: r.linkLabel })),
    ).toEqual([{ id: 'n2', label: 'berkaitan dengan' }]);
    expect(getRelatedNodes(map, LINKS, 'n2').map((r) => r.node.id)).toEqual(['n1']);
  });

  it('membuka leluhur yang collapsed dan menaikkan level detail hanya sejauh yang dibutuhkan', () => {
    const map = makeMap(NODES);
    const collapsed = new Set(['root', 'n1', 'n1a', 'n2']);
    const { nextCollapsedIds, nextDetailLevel } = computeRevealUpdate(map, 'n1a1', collapsed, 1);

    // Leluhur tujuan dibuka permanen, cabang lain tetap collapsed
    expect(nextCollapsedIds.has('root')).toBe(false);
    expect(nextCollapsedIds.has('n1')).toBe(false);
    expect(nextCollapsedIds.has('n1a')).toBe(false);
    expect(nextCollapsedIds.has('n2')).toBe(true);
    // Detail level dinaikkan tepat ke level tujuan (3)
    expect(nextDetailLevel).toBe(3);

    // Jika detailLevel sudah cukup tinggi, tidak diturunkan
    const keepHigher = computeRevealUpdate(map, 'n1', new Set(['root']), 4);
    expect(keepHigher.nextDetailLevel).toBe(4);
  });

  it('memformat sumber dokumen sesuai jenis berkas', () => {
    expect(
      formatSourceCitation({ id: 'd1', file_name: 'Normalisasi.pptx', file_type: 'pptx' }, 7),
    ).toBe('Normalisasi.pptx, slide 7');
    expect(
      formatSourceCitation({ id: 'd2', file_name: 'Catatan.docx', file_type: 'docx' }, 3),
    ).toBe('Catatan.docx, hlm ± 3');
    expect(formatSourceCitation({ id: 'd3', file_name: 'Modul.pdf', file_type: 'pdf' }, 12)).toBe(
      'Modul.pdf, hlm 12',
    );
    expect(
      formatSourceCitation({ id: 'd4', file_name: 'Diagram.png', file_type: 'image' }, 1),
    ).toBe('Diagram.png');
  });
});
