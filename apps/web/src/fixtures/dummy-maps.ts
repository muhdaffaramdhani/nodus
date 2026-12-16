import type { LayoutInput, RawMapNode } from '@/components/map/layout';

export const DUMMY_MAP_SMALL: LayoutInput = {
  nodes: [
    {
      id: 'n1',
      parent_id: null,
      label: 'Basis Data Relasional',
      detail: 'Sistem penyimpanan data terstruktur dalam bentuk tabel berelasi.',
      level: 0,
      source_page: 1,
    },
    {
      id: 'n2',
      parent_id: 'n1',
      label: 'Model Relasional',
      detail: 'Representasi entitas menggunakan tabel, baris (tuple), dan kolom (atribut).',
      level: 1,
      source_page: 2,
    },
    {
      id: 'n3',
      parent_id: 'n1',
      label: 'Bahasa Kueri SQL',
      detail: 'Bahasa deklaratif untuk mendefinisikan dan memanipulasi data.',
      level: 1,
      source_page: 4,
    },
    {
      id: 'n4',
      parent_id: 'n1',
      label: 'Normalisasi Skema',
      detail: 'Proses dekomposisi tabel untuk mengurangi redundansi.',
      level: 1,
      source_page: 6,
    },
    {
      id: 'n5',
      parent_id: 'n2',
      label: 'Primary Key',
      detail: 'Atribut unik yang mengidentifikasi setiap baris dalam tabel.',
      level: 2,
      source_page: 3,
    },
    {
      id: 'n6',
      parent_id: 'n2',
      label: 'Foreign Key',
      detail: 'Kunci tamu yang menjaga integritas referensial antar tabel.',
      level: 2,
      source_page: 3,
    },
    {
      id: 'n7',
      parent_id: 'n3',
      label: 'DDL dan DML',
      detail: 'Sub-bahasa untuk definisi struktur tabel dan manipulasi baris.',
      level: 2,
      source_page: 5,
    },
    {
      id: 'n8',
      parent_id: 'n3',
      label: 'Operasi Join',
      detail: 'Menggabungkan baris dari dua atau lebih tabel berdasarkan relasi.',
      level: 2,
      source_page: 5,
    },
    {
      id: 'n9',
      parent_id: 'n4',
      label: 'Bentuk Normal 1NF-3NF',
      detail: 'Tahapan penghapusan dependensi parsial dan transitif.',
      level: 2,
      source_page: 7,
    },
    {
      id: 'n10',
      parent_id: 'n4',
      label: 'Boyce-Codd Normal Form',
      detail: 'Bentuk normal yang memastikan setiap determinan adalah candidate key.',
      level: 2,
      source_page: 8,
    },
  ],
  links: [
    {
      id: 'l1',
      from_node: 'n8',
      to_node: 'n6',
      label: 'menggunakan',
    },
  ],
};

function buildLargeDummyNodes(): RawMapNode[] {
  const nodes: RawMapNode[] = [
    {
      id: 'g1',
      parent_id: null,
      label: 'Ilmu Komputer Dasar',
      detail: 'Gambaran umum fondasi komputasi, algoritma, dan sistem.',
      level: 0,
      source_page: 1,
    },
  ];

  // 5 cabang utama (level 1), masing-masing 3 sub-cabang (level 2),
  // dan sebagian punya anak level 3 hingga total tepat 60 simpul.
  const branches = [
    'Struktur Data',
    'Algoritma Pencarian',
    'Sistem Operasi',
    'Jaringan Komputer',
    'Rekayasa Perangkat Lunak',
  ];

  for (let b = 0; b < branches.length && nodes.length < 60; b++) {
    const l1Id = `g-l1-${b + 1}`;
    nodes.push({
      id: l1Id,
      parent_id: 'g1',
      label: branches[b]!,
      level: 1,
      source_page: b + 2,
    });

    for (let c = 0; c < 3 && nodes.length < 60; c++) {
      const l2Id = `g-l2-${b + 1}-${c + 1}`;
      nodes.push({
        id: l2Id,
        parent_id: l1Id,
        label: `${branches[b]} ${c + 1}`,
        level: 2,
        source_page: b + c + 3,
      });

      for (let d = 0; d < 3 && nodes.length < 60; d++) {
        nodes.push({
          id: `g-l3-${b + 1}-${c + 1}-${d + 1}`,
          parent_id: l2Id,
          label: `Topik ${b + 1}.${c + 1}.${d + 1}`,
          level: 3,
          source_page: b + c + d + 4,
        });
      }
    }
  }

  // Pastikan tepat 60 simpul
  while (nodes.length < 60) {
    const idx = nodes.length + 1;
    nodes.push({
      id: `g-extra-${idx}`,
      parent_id: 'g-l1-1',
      label: `Konsep Tambahan ${idx}`,
      level: 2,
      source_page: 10,
    });
  }

  return nodes;
}

export const DUMMY_MAP_LARGE: LayoutInput = {
  nodes: buildLargeDummyNodes(),
  links: [
    {
      id: 'gl1',
      from_node: 'g-l1-2',
      to_node: 'g-l1-1',
      label: 'berbasis',
    },
  ],
};
