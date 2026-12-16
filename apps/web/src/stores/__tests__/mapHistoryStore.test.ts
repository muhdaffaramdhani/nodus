import { MAX_HISTORY_STEPS } from '@nodus/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useMapHistoryStore, type MapHistoryEntry } from '../mapHistoryStore';

function makeMoveEntry(i: number): MapHistoryEntry {
  return {
    type: 'move_node',
    sessionId: 'sess-1',
    nodeId: `node-${i}`,
    before: { pos_x: 0, pos_y: 0 },
    after: { pos_x: i * 10, pos_y: i * 10 },
  };
}

describe('useMapHistoryStore', () => {
  beforeEach(() => {
    useMapHistoryStore.getState().setSession('sess-1');
    useMapHistoryStore.getState().clear();
  });

  it('melakukan push, undo, redo, dan membatasi stack hingga MAX_HISTORY_STEPS', async () => {
    const store = useMapHistoryStore.getState();
    for (let i = 1; i <= MAX_HISTORY_STEPS + 5; i += 1) {
      store.push(makeMoveEntry(i));
    }

    expect(useMapHistoryStore.getState().past).toHaveLength(MAX_HISTORY_STEPS);

    const applyUndo = vi.fn().mockResolvedValue(undefined);
    const applyRedo = vi.fn().mockResolvedValue(undefined);
    const onReloadMap = vi.fn().mockResolvedValue(undefined);

    await useMapHistoryStore.getState().undo({ applyUndo, applyRedo, onReloadMap });
    expect(applyUndo).toHaveBeenCalledTimes(1);
    expect(useMapHistoryStore.getState().past).toHaveLength(MAX_HISTORY_STEPS - 1);
    expect(useMapHistoryStore.getState().future).toHaveLength(1);

    await useMapHistoryStore.getState().redo({ applyUndo, applyRedo, onReloadMap });
    expect(applyRedo).toHaveBeenCalledTimes(1);
    expect(useMapHistoryStore.getState().past).toHaveLength(MAX_HISTORY_STEPS);
    expect(useMapHistoryStore.getState().future).toHaveLength(0);
  });

  it('mempertahankan entri di stack dan menandai pendingRetry saat sinkronisasi gagal', async () => {
    const entry = makeMoveEntry(1);
    useMapHistoryStore.getState().push(entry);

    const applyUndo = vi.fn().mockRejectedValue(new Error('Koneksi terputus'));
    const applyRedo = vi.fn();
    const onReloadMap = vi.fn().mockResolvedValue(undefined);

    await useMapHistoryStore.getState().undo({ applyUndo, applyRedo, onReloadMap });

    const state = useMapHistoryStore.getState();
    expect(state.past).toHaveLength(1);
    expect(state.future).toHaveLength(0);
    expect(state.syncError).toBe('Koneksi terputus');
    expect(state.pendingRetry).toBe('undo');
    expect(onReloadMap).toHaveBeenCalledTimes(1);
  });
});
