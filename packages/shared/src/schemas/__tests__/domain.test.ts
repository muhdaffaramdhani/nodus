import { describe, expect, it } from 'vitest';
import {
  attemptSchema,
  documentSchema,
  linkSchema,
  mergeDraftSchema,
  nodeSchema,
  questionSchema,
  sessionSchema,
} from '../../index.js';

describe('domain schemas', () => {
  const now = '2026-12-16T10:00:00.000Z';

  it('accepts valid domain entities', () => {
    expect(
      sessionSchema.parse({
        id: 'sess-1',
        user_id: 'local',
        title: 'Algoritma Lanjut',
        created_at: now,
      }).title,
    ).toBe('Algoritma Lanjut');

    expect(
      documentSchema.parse({
        id: 'doc-1',
        user_id: 'local',
        session_id: 'sess-1',
        file_name: 'modul.pdf',
        file_type: 'pdf',
        order_no: 1,
        page_count: 12,
        status: 'ready',
        error_message: null,
        storage_path: 'uploads/modul.pdf',
        created_at: now,
      }).status,
    ).toBe('ready');

    expect(
      nodeSchema.parse({
        id: 'node-1',
        user_id: 'local',
        session_id: 'sess-1',
        parent_id: null,
        label: 'Struktur Data Graf',
        detail: 'Representasi simpul dan sisi.',
        level: 0,
        source_doc_id: 'doc-1',
        source_page: 1,
        edited_by_user: false,
        pos_x: 0,
        pos_y: 0,
      }).id,
    ).toBe('node-1');

    expect(
      linkSchema.parse({
        id: 'link-1',
        user_id: 'local',
        session_id: 'sess-1',
        from_node: 'node-1',
        to_node: 'node-2',
        label: 'mencakup',
      }).label,
    ).toBe('mencakup');

    expect(
      questionSchema.parse({
        id: 'q-1',
        user_id: 'local',
        session_id: 'sess-1',
        node_id: 'node-1',
        type: 'mcq',
        question: 'Apa komponen graf?',
        options: ['Simpul dan sisi', 'Hanya angka', 'Tabel', 'Berkas'],
        answer_key: 'Simpul dan sisi',
        explanation: 'Graf terdiri dari simpul dan sisi.',
        difficulty: 'easy',
      }).type,
    ).toBe('mcq');

    expect(
      attemptSchema.parse({
        id: 'att-1',
        user_id: 'local',
        session_id: 'sess-1',
        score: 100,
        answers: [
          {
            question_id: 'q-1',
            node_id: 'node-1',
            selected_answer: 'Simpul dan sisi',
            is_correct: true,
          },
        ],
        created_at: now,
      }).score,
    ).toBe(100);

    expect(
      mergeDraftSchema.parse({
        id: 'draft-1',
        user_id: 'local',
        session_id: 'sess-1',
        document_id: 'doc-2',
        operations_json: [
          {
            type: 'extend_detail',
            node_id: 'node-1',
            additional_detail: 'Tambahan detail.',
          },
        ],
        status: 'pending',
      }).status,
    ).toBe('pending');
  });

  it('rejects invalid user_id, document status, or attempt score', () => {
    expect(() =>
      sessionSchema.parse({
        id: 'sess-1',
        user_id: '   ',
        title: 'Test',
        created_at: now,
      }),
    ).toThrow();

    expect(() =>
      documentSchema.parse({
        id: 'doc-1',
        user_id: 'local',
        session_id: 'sess-1',
        file_name: 'modul.pdf',
        file_type: 'pdf',
        order_no: 1,
        page_count: 10,
        status: 'unknown',
        error_message: null,
        storage_path: 'uploads/modul.pdf',
        created_at: now,
      }),
    ).toThrow();

    expect(() =>
      attemptSchema.parse({
        id: 'att-1',
        user_id: 'local',
        session_id: 'sess-1',
        score: 120,
        answers: [],
        created_at: now,
      }),
    ).toThrow();
  });
});
