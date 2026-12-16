import type { MergeOperation } from '@nodus/shared';

export interface MergeDependencyState {
  disabledIndices: ReadonlySet<number>;
  effectiveSelectedIndices: number[];
  disabledReasons: ReadonlyMap<number, string>;
}

/**
 * Menghitung operasi mana yang harus dinonaktifkan karena bergantung pada `add_node` (`temp_id`)
 * yang tidak dicentang, sehingga tidak pernah mengirim referensi yatim ke `apply-merge`.
 */
export function computeMergeDependencyState(
  operations: readonly MergeOperation[],
  rawSelected: ReadonlySet<number>,
): MergeDependencyState {
  const indexByTempId = new Map<string, number>();
  operations.forEach((op, idx) => {
    if (op.type === 'add_node') {
      indexByTempId.set(op.temp_id, idx);
    }
  });

  const disabledIndices = new Set<number>();
  const disabledReasons = new Map<number, string>();

  // Iterasi berulang sampai stabil untuk menangani rantai add_node bertingkat
  let changed = true;
  while (changed) {
    changed = false;
    operations.forEach((op, idx) => {
      if (disabledIndices.has(idx)) {
        return;
      }

      if (op.type === 'add_node') {
        const parentIdx = indexByTempId.get(op.parent_id);
        if (
          parentIdx !== undefined &&
          (!rawSelected.has(parentIdx) || disabledIndices.has(parentIdx))
        ) {
          disabledIndices.add(idx);
          disabledReasons.set(idx, 'Memerlukan simpul induk baru yang dicentang');
          changed = true;
        }
      } else if (op.type === 'add_link') {
        const fromIdx = indexByTempId.get(op.from);
        const toIdx = indexByTempId.get(op.to);
        const fromDisabled =
          fromIdx !== undefined && (!rawSelected.has(fromIdx) || disabledIndices.has(fromIdx));
        const toDisabled =
          toIdx !== undefined && (!rawSelected.has(toIdx) || disabledIndices.has(toIdx));
        if (fromDisabled || toDisabled) {
          disabledIndices.add(idx);
          disabledReasons.set(idx, 'Memerlukan simpul baru terkait yang dicentang');
          changed = true;
        }
      }
    });
  }

  const effectiveSelectedIndices: number[] = [];
  for (let i = 0; i < operations.length; i += 1) {
    if (rawSelected.has(i) && !disabledIndices.has(i)) {
      effectiveSelectedIndices.push(i);
    }
  }

  return {
    disabledIndices,
    effectiveSelectedIndices,
    disabledReasons,
  };
}
