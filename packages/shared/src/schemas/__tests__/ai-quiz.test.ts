import { describe, expect, it } from 'vitest';
import { getAiQuizJsonSchema, validateQuizOutput } from '../../index.js';

const validNodeIds = new Set(['node-1', 'node-2']);

describe('aiQuizOutputSchema & validateQuizOutput (5.3)', () => {
  it('accepts valid MCQ and TF questions matching expectedCount', () => {
    const result = validateQuizOutput(
      {
        questions: [
          {
            node_id: 'node-1',
            type: 'mcq',
            question: 'Apa fungsi indeks pada basis data?',
            options: [
              'Mempercepat pencarian',
              'Menghapus tabel',
              'Mengganti skema',
              'Mencadangkan',
            ],
            answer_key: 'Mempercepat pencarian',
            explanation: 'Indeks mempercepat pembacaan baris.',
            difficulty: 'medium',
          },
          {
            node_id: 'node-2',
            type: 'tf',
            question: 'Primary key boleh bernilai NULL.',
            answer_key: 'false',
            explanation: 'Primary key wajib unik dan tidak boleh NULL.',
            difficulty: 'easy',
          },
        ],
      },
      { validNodeIds, expectedCount: 2 },
    );

    expect(result.success).toBe(true);
  });

  it('generates JSON schema via z.toJSONSchema', () => {
    const schema = getAiQuizJsonSchema();
    expect(schema).toHaveProperty('type', 'object');
    expect(schema).toHaveProperty('properties.questions');
  });

  it('rejects MCQ with != 4 options or invalid answer_key', () => {
    const badOptions = validateQuizOutput(
      {
        questions: [
          {
            node_id: 'node-1',
            type: 'mcq',
            question: 'Pertanyaan?',
            options: ['A', 'B', 'C'],
            answer_key: 'A',
            explanation: 'Penjelasan.',
            difficulty: 'easy',
          },
        ],
      },
      { validNodeIds },
    );
    expect(badOptions.success).toBe(false);

    const badKey = validateQuizOutput(
      {
        questions: [
          {
            node_id: 'node-1',
            type: 'mcq',
            question: 'Pertanyaan?',
            options: ['A', 'B', 'C', 'D'],
            answer_key: 'Z',
            explanation: 'Penjelasan.',
            difficulty: 'easy',
          },
        ],
      },
      { validNodeIds },
    );
    expect(badKey.success).toBe(false);
  });

  it('rejects unknown node_id and mismatched expectedCount', () => {
    const result = validateQuizOutput(
      {
        questions: [
          {
            node_id: 'node-999',
            type: 'tf',
            question: 'Benar atau salah?',
            answer_key: 'true',
            explanation: 'Penjelasan.',
            difficulty: 'hard',
          },
        ],
      },
      { validNodeIds, expectedCount: 3 },
    );

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors).toHaveLength(2);
    }
  });
});
