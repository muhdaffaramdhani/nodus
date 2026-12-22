import { MAX_MANUAL_NODES_PER_MAP } from '@nodus/shared';
import { Check, GitFork, Link2, Pencil, Plus, Redo2, RotateCcw, Trash2, Undo2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { RawMapNode } from './layout';

export interface EditToolbarProps {
  selectedNode: RawMapNode | null;
  totalNodesCount: number;
  canUndo?: boolean;
  canRedo?: boolean;
  isHistorySyncing?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onAddChild: () => void;
  onAddSibling: () => void;
  onRename: () => void;
  onDelete: () => void;
  onConnect: () => void;
  onResetLayout: () => void;
  onExitEdit: () => void;
}

export function EditToolbar({
  selectedNode,
  totalNodesCount,
  canUndo = false,
  canRedo = false,
  isHistorySyncing = false,
  onUndo,
  onRedo,
  onAddChild,
  onAddSibling,
  onRename,
  onDelete,
  onConnect,
  onResetLayout,
  onExitEdit,
}: EditToolbarProps) {
  const isAtManualLimit = totalNodesCount >= MAX_MANUAL_NODES_PER_MAP;
  const isRoot = selectedNode?.parent_id === null;
  const hasSelection = selectedNode !== null;

  return (
    <div
      role="toolbar"
      aria-label="Alat editor peta konsep"
      className="border-border bg-surface/95 flex flex-wrap items-center gap-1.5 rounded-lg border px-2.5 py-1.5 shadow-md backdrop-blur"
    >
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={!hasSelection || isAtManualLimit}
        title={
          isAtManualLimit
            ? `Batas maksimal ${MAX_MANUAL_NODES_PER_MAP} simpul tercapai`
            : 'Tambah simpul anak'
        }
        onClick={onAddChild}
      >
        <Plus className="size-3.5" aria-hidden="true" />
        <span>Tambah anak</span>
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={!hasSelection || isRoot || isAtManualLimit}
        title={
          isAtManualLimit
            ? `Batas maksimal ${MAX_MANUAL_NODES_PER_MAP} simpul tercapai`
            : isRoot
              ? 'Simpul akar tidak memiliki saudara'
              : 'Tambah simpul saudara'
        }
        onClick={onAddSibling}
      >
        <GitFork className="size-3.5" aria-hidden="true" />
        <span>Tambah saudara</span>
      </Button>

      <Button type="button" variant="ghost" size="sm" disabled={!hasSelection} onClick={onRename}>
        <Pencil className="size-3.5" aria-hidden="true" />
        <span>Ubah nama</span>
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={!hasSelection || isRoot}
        title={isRoot ? 'Simpul akar tidak dapat dihapus' : 'Hapus simpul'}
        onClick={onDelete}
      >
        <Trash2 className="size-3.5 text-danger-fg" aria-hidden="true" />
        <span>Hapus</span>
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={!hasSelection}
        title="Hubungkan ke simpul lain"
        onClick={onConnect}
      >
        <Link2 className="size-3.5" aria-hidden="true" />
        <span>Hubungkan</span>
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="sm"
        title="Kembalikan tata letak otomatis"
        onClick={onResetLayout}
      >
        <RotateCcw className="size-3.5" aria-hidden="true" />
        <span>Tata ulang</span>
      </Button>

      {isAtManualLimit ? (
        <span className="text-muted-foreground px-1.5 text-xs">
          Batas {MAX_MANUAL_NODES_PER_MAP} simpul tercapai
        </span>
      ) : null}

      <div className="bg-border mx-1 h-5 w-px" aria-hidden="true" />

      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={!canUndo || isHistorySyncing}
        aria-label="Urungkan (Ctrl+Z)"
        title="Urungkan (Ctrl+Z)"
        onClick={onUndo}
      >
        <Undo2 className="size-4" aria-hidden="true" />
      </Button>

      <Button
        type="button"
        variant="ghost"
        size="icon"
        disabled={!canRedo || isHistorySyncing}
        aria-label="Ulangi (Ctrl+Shift+Z)"
        title="Ulangi (Ctrl+Shift+Z)"
        onClick={onRedo}
      >
        <Redo2 className="size-4" aria-hidden="true" />
      </Button>

      <div className="bg-border mx-1 h-5 w-px" aria-hidden="true" />

      <Button type="button" size="sm" onClick={onExitEdit}>
        <Check className="size-3.5" aria-hidden="true" />
        <span>Selesai</span>
      </Button>
    </div>
  );
}
