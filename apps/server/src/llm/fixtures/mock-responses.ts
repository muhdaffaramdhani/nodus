import type { AiMapOutput, AiMergeOutput, AiQuizOutput } from '@nodus/shared';

export const MOCK_MAP_FIXTURE: AiMapOutput = {
  nodes: [
    {
      temp_id: 'n1',
      parent_temp_id: null,
      label: 'Sistem Manajemen Basis Data',
      detail: 'Perangkat lunak untuk mengelola, menyimpan, dan mengambil data secara terstruktur.',
      source: { page: 1 },
    },
    {
      temp_id: 'n2',
      parent_temp_id: 'n1',
      label: 'Model Data Relasional',
      detail: 'Mengorganisasikan data ke dalam tabel dengan baris dan kolom yang saling berelasi.',
      source: { page: 2 },
    },
    {
      temp_id: 'n3',
      parent_temp_id: 'n1',
      label: 'Normalisasi Skema Tabel',
      detail: 'Proses mengurangi redundansi data dan menjaga integritas relasi antar tabel.',
      source: { page: 3 },
    },
  ],
  links: [
    {
      from: 'n3',
      to: 'n2',
      label: 'menyempurnakan',
    },
  ],
};

export const MOCK_MERGE_FIXTURE: AiMergeOutput = {
  operations: [
    {
      type: 'add_node',
      temp_id: 'tmp-1',
      parent_id: 'n1',
      label: 'Indeks dan Optimasi Kueri',
      detail: 'Struktur B-Tree untuk mempercepat pencarian baris tanpa memindai seluruh tabel.',
      source: { page: 1 },
    },
  ],
};

export const MOCK_QUIZ_FIXTURE: AiQuizOutput = {
  questions: [
    {
      node_id: 'n2',
      type: 'mcq',
      question: 'Bagaimana data diorganisasikan dalam model relasional?',
      options: [
        'Dalam bentuk tabel berisi baris dan kolom',
        'Dalam berkas teks tanpa skema',
        'Dalam antrean FIFO saja',
        'Hanya dalam graf tak berarah',
      ],
      answer_key: 'Dalam bentuk tabel berisi baris dan kolom',
      explanation: 'Model relasional menyimpan entitas dan relasi dalam struktur tabel.',
      difficulty: 'easy',
    },
  ],
};
