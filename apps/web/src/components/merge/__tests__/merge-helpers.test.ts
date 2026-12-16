import type { MergeOperation } from '@nodus/shared';
import { describe, expect, it } from 'vitest';
import { computeMergeDependencyState } from '../merge-helpers';

const OPS: MergeOperation[] = [
  {
    type: 'add_node',
    temp_id: 'm1_1',
    parent_id: 'root',
    label: 'Induk Baru',
    detail: 'Detail induk baru.',
    source: { page: 1 },
  },
  {
    type: 'add_node',
    temp_id: 'm1_2',
    parent_id: 'm1_1',
    label: 'Anak Baru',
    detail: 'Detail anak baru.',
    source: { page: 1 },
  },
  {
    type: 'add_link',
    from: 'm1_2',
    to: 'existing-1',
    label: 'terkait',
  },
  {
    type: 'extend_detail',
    node_id: 'existing-1',
    additional_detail: 'Tambahan.',
  },
];

describe('computeMergeDependencyState', () => {
  it('menonaktifkan add_node anak dan add_link berantai saat induk baru tidak dicentang', () => {
    const state = computeMergeDependencyState(OPS, new Set([1, 2, 3]));
    expect(state.disabledIndices.has(1)).toBe(true);
    expect(state.disabledIndices.has(2)).toBe(true);
    expect(state.disabledIndices.has(3)).toBe(false);
    expect(state.effectiveSelectedIndices).toEqual([3]);
  });

  it('mengaktifkan semua saat induk baru dicentang', () => {
    const state = computeMergeDependencyState(OPS, new Set([0, 1, 2, 3]));
    expect(state.disabledIndices.size).toBe(0);
    expect(state.effectiveSelectedIndices).toEqual([0, 1, 2, 3]);
  });

  it('menonaktifkan extend_detail pada simpul edited_by_user dan menandai merge_into sebagai sumber saja', () => {
    const opsWithEdited: MergeOperation[] = [
      {
        type: 'add_node',
        temp_id: 'm1_1',
        parent_id: 'edited-1',
        label: 'Anak Simpul Edit',
        detail: 'Tetap aktif.',
        source: { page: 1 },
      },
      {
        type: 'add_link',
        from: 'edited-1',
        to: 'existing-1',
        label: 'terkait',
      },
      {
        type: 'extend_detail',
        node_id: 'edited-1',
        additional_detail: 'Tidak boleh menimpa.',
      },
      {
        type: 'merge_into',
        target_node_id: 'edited-1',
        additional_detail: 'Sumber baru.',
        source: { page: 2 },
      },
    ];

    const state = computeMergeDependencyState(opsWithEdited, new Set([0, 1, 2, 3]), {
      editedNodeIds: new Set(['edited-1']),
    });

    expect(state.disabledIndices.has(2)).toBe(true);
    expect(state.disabledReasons.get(2)).toBe('Simpul sudah diedit — tidak diubah');
    expect(state.disabledIndices.has(0)).toBe(false);
    expect(state.disabledIndices.has(1)).toBe(false);
    expect(state.disabledIndices.has(3)).toBe(false);
    expect(state.sourceOnlyNotes.get(3)).toBe('hanya mencatat sumber, isi tidak berubah');
    expect(state.effectiveSelectedIndices).toEqual([0, 1, 3]);
  });
});
