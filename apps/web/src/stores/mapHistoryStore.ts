import { MAX_HISTORY_STEPS } from '@nodus/shared';
import { create } from 'zustand';

export interface HistoryNodeSnapshot {
  id: string;
  parent_id: string;
  label: string;
  detail: string;
  source_doc_id: string | null;
  source_page: number | null;
  edited_by_user: boolean;
  pos_x: number;
  pos_y: number;
}

export interface HistoryLinkSnapshot {
  id: string;
  from_node: string;
  to_node: string;
  label: string;
}

export type MapHistoryEntry =
  | {
      type: 'create_node';
      sessionId: string;
      node: HistoryNodeSnapshot;
      undoOpId: string;
      redoOpId: string;
    }
  | {
      type: 'update_node';
      sessionId: string;
      nodeId: string;
      before: { label: string; detail: string; edited_by_user: boolean };
      after: { label: string; detail: string; edited_by_user: boolean };
    }
  | {
      type: 'delete_subtree';
      sessionId: string;
      rootNodeId: string;
      deletionId: string;
      undoOpId: string;
      redoOpId: string;
    }
  | {
      type: 'move_node';
      sessionId: string;
      nodeId: string;
      before: { pos_x: number; pos_y: number };
      after: { pos_x: number; pos_y: number };
    }
  | {
      type: 'reset_layout';
      sessionId: string;
      beforePositions: Array<{ id: string; pos_x: number; pos_y: number }>;
    }
  | {
      type: 'create_link';
      sessionId: string;
      link: HistoryLinkSnapshot;
      undoOpId: string;
      redoOpId: string;
    }
  | {
      type: 'delete_link';
      sessionId: string;
      link: HistoryLinkSnapshot;
      undoOpId: string;
      redoOpId: string;
    };

export interface HistoryExecutor {
  applyUndo: (entry: MapHistoryEntry) => Promise<void>;
  applyRedo: (entry: MapHistoryEntry) => Promise<MapHistoryEntry | void>;
  onReloadMap: () => Promise<void>;
}

interface MapHistoryState {
  sessionId: string | null;
  past: MapHistoryEntry[];
  future: MapHistoryEntry[];
  isSyncing: boolean;
  syncError: string | null;
  pendingRetry: 'undo' | 'redo' | null;
  notice: string | null;

  setSession: (sessionId: string | null) => void;
  push: (entry: MapHistoryEntry) => void;
  clear: (notice?: string) => void;
  clearError: () => void;
  clearNotice: () => void;
  undo: (executor: HistoryExecutor) => Promise<void>;
  redo: (executor: HistoryExecutor) => Promise<void>;
}

function generateOpId(): string {
  return crypto.randomUUID();
}

export { generateOpId };

export const useMapHistoryStore = create<MapHistoryState>((set, get) => ({
  sessionId: null,
  past: [],
  future: [],
  isSyncing: false,
  syncError: null,
  pendingRetry: null,
  notice: null,

  setSession: (sessionId) => {
    if (get().sessionId === sessionId) {
      return;
    }
    set({
      sessionId,
      past: [],
      future: [],
      isSyncing: false,
      syncError: null,
      pendingRetry: null,
      notice: null,
    });
  },

  push: (entry) => {
    set((state) => {
      const nextPast = [...state.past, entry];
      if (nextPast.length > MAX_HISTORY_STEPS) {
        nextPast.shift();
      }
      return {
        past: nextPast,
        future: [],
        syncError: null,
        pendingRetry: null,
        notice: null,
      };
    });
  },

  clear: (notice) => {
    set({
      past: [],
      future: [],
      syncError: null,
      pendingRetry: null,
      notice: notice ?? null,
    });
  },

  clearError: () => set({ syncError: null, pendingRetry: null }),
  clearNotice: () => set({ notice: null }),

  undo: async (executor) => {
    const state = get();
    if (state.isSyncing || state.past.length === 0) {
      return;
    }
    const entry = state.past[state.past.length - 1];
    if (!entry) {
      return;
    }

    set({ isSyncing: true, syncError: null, pendingRetry: null });
    try {
      await executor.applyUndo(entry);
      set((curr) => ({
        past: curr.past.slice(0, -1),
        future: [entry, ...curr.future].slice(0, MAX_HISTORY_STEPS),
        isSyncing: false,
        syncError: null,
        pendingRetry: null,
      }));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal membatalkan perubahan.';
      set({
        isSyncing: false,
        syncError: message,
        pendingRetry: 'undo',
      });
      await executor.onReloadMap();
    }
  },

  redo: async (executor) => {
    const state = get();
    if (state.isSyncing || state.future.length === 0) {
      return;
    }
    const entry = state.future[0];
    if (!entry) {
      return;
    }

    set({ isSyncing: true, syncError: null, pendingRetry: null });
    try {
      const updated = await executor.applyRedo(entry);
      const nextEntry = updated ?? entry;
      set((curr) => {
        const nextPast = [...curr.past, nextEntry];
        if (nextPast.length > MAX_HISTORY_STEPS) {
          nextPast.shift();
        }
        return {
          past: nextPast,
          future: curr.future.slice(1),
          isSyncing: false,
          syncError: null,
          pendingRetry: null,
        };
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal mengulangi perubahan.';
      set({
        isSyncing: false,
        syncError: message,
        pendingRetry: 'redo',
      });
      await executor.onReloadMap();
    }
  },
}));
