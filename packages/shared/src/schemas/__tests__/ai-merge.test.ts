import { describe, expect, it } from 'vitest';
import { getAiMergeJsonSchema, validateMergeOutput } from '../../index.js';

const existingNodes = [
  { id: 'node-1', edited_by_user: false },
  { id: 'node-2', edited_by_user: true },
];

describe('aiMergeOutputSchema & validateMergeOutput (5.2)', () => {
  it('accepts valid merge operations including chained add_node', () => {
    const result = validateMergeOutput(
      {
        operations: [
          {
            type: 'add_node',
            temp_id: 'tmp-1',
            parent_id: 'node-1',
            label: 'Subtopik Baru',
            detail: 'Penjelasan subtopik baru.',
            source: { page: 4 },
          },
          {
            type: 'add_node',
            temp_id: 'tmp-2',
            parent_id: 'tmp-1',
            label: 'Detail Lanjutan',
            detail: 'Penjelasan anak dari simpul baru.',
            source: { page: 5 },
          },
          {
            type: 'add_link',
            from: 'tmp-1',
            to: 'node-2',
            label: 'terkait',
          },
          {
            type: 'extend_detail',
            node_id: 'node-1',
            additional_detail: 'Penjelasan tambahan dari dokumen kedua.',
          },
          {
            type: 'merge_into',
            target_node_id: 'node-2',
            source: { page: 6 },
          },
        ],
      },
      existingNodes,
    );

    expect(result.success).toBe(true);
  });

  it('generates JSON schema via z.toJSONSchema', () => {
    const schema = getAiMergeJsonSchema();
    expect(schema).toHaveProperty('type', 'object');
    expect(schema).toHaveProperty('properties.operations');
  });

  it('rejects extend_detail on node with edited_by_user=true', () => {
    const result = validateMergeOutput(
      {
        operations: [
          {
            type: 'extend_detail',
            node_id: 'node-2',
            additional_detail: 'Mencoba menimpa simpul hasil edit.',
          },
        ],
      },
      existingNodes,
    );

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors.some((e) => e.includes('edited_by_user=true'))).toBe(true);
    }
  });

  it('rejects unknown IDs, self-loop links, and temp_id collisions', () => {
    const result = validateMergeOutput(
      {
        operations: [
          {
            type: 'add_node',
            temp_id: 'node-1',
            parent_id: 'missing-parent',
            label: 'Tabrakan ID',
            detail: 'Detail.',
            source: { page: 1 },
          },
          {
            type: 'add_link',
            from: 'node-1',
            to: 'node-1',
            label: 'self',
          },
          {
            type: 'merge_into',
            target_node_id: 'missing-target',
            source: { page: 2 },
          },
        ],
      },
      existingNodes,
    );

    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.errors.length).toBeGreaterThanOrEqual(3);
    }
  });

  it('allows add_node parented to, add_link touching, and merge_into targeting edited_by_user=true node', () => {
    const result = validateMergeOutput(
      {
        operations: [
          {
            type: 'add_node',
            temp_id: 'm1_child',
            parent_id: 'node-2',
            label: 'Sub-konsep di bawah simpul edit',
            detail: 'Detail anak baru.',
            source: { page: 2 },
          },
          {
            type: 'add_link',
            from: 'node-1',
            to: 'node-2',
            label: 'terkait dengan',
          },
          {
            type: 'merge_into',
            target_node_id: 'node-2',
            additional_detail: 'Catatan tambahan sumber baru.',
            source: { page: 3 },
          },
        ],
      },
      existingNodes,
    );

    expect(result.success).toBe(true);
  });
});
