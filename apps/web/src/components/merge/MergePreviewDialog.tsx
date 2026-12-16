import type { ApplyMergeResponse, MergeDraft, MergeOperation } from '@nodus/shared';
import { Info, Loader2, Lock } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { RawMapNode } from '@/components/map/layout';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { applyMergeDraft, rejectMergeDraft } from '@/lib/api';
import { cn } from '@/lib/utils';
import { computeMergeDependencyState } from './merge-helpers';

export interface MergePreviewDialogProps {
  open: boolean;
  onClose: () => void;
  draft: MergeDraft | null;
  documentName?: string;
  existingNodes: readonly RawMapNode[];
  onApplied: (result: ApplyMergeResponse) => void;
  onRejected: (draftId: string) => void;
}

type OpGroupKey = MergeOperation['type'];

const GROUP_META: ReadonlyArray<{ type: OpGroupKey; title: string }> = [
  { type: 'add_node', title: 'Simpul baru' },
  { type: 'add_link', title: 'Hubungan baru' },
  { type: 'extend_detail', title: 'Penjelasan diperluas' },
  { type: 'merge_into', title: 'Digabung dengan simpul yang ada' },
];

export function MergePreviewDialog({
  open,
  onClose,
  draft,
  documentName,
  existingNodes,
  onApplied,
  onRejected,
}: MergePreviewDialogProps) {
  const operations = useMemo(() => draft?.operations_json ?? [], [draft]);
  const [selectedSet, setSelectedSet] = useState<Set<number>>(() => new Set());
  const [submitting, setSubmitting] = useState<'apply' | 'reject' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !draft) {
      return;
    }
    setSelectedSet(new Set(draft.operations_json.map((_, idx) => idx)));
    setError(null);
  }, [open, draft]);

  const nodeLabelById = useMemo(() => {
    const map = new Map(existingNodes.map((n) => [n.id, n]));
    return map;
  }, [existingNodes]);

  const tempLabelById = useMemo(() => {
    const map = new Map<string, string>();
    for (const op of operations) {
      if (op.type === 'add_node') {
        map.set(op.temp_id, op.label);
      }
    }
    return map;
  }, [operations]);

  const editedNodeIds = useMemo(
    () => new Set(existingNodes.filter((n) => n.edited_by_user).map((n) => n.id)),
    [existingNodes],
  );

  const dependency = useMemo(
    () => computeMergeDependencyState(operations, selectedSet, { editedNodeIds }),
    [operations, selectedSet, editedNodeIds],
  );

  const selectableCount = operations.length - dependency.disabledIndices.size;
  const allSelected =
    selectableCount > 0 && dependency.effectiveSelectedIndices.length === selectableCount;

  const toggleIndex = (idx: number) => {
    if (dependency.disabledIndices.has(idx) || submitting) {
      return;
    }
    setSelectedSet((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  };

  const toggleAll = () => {
    if (submitting) {
      return;
    }
    if (allSelected) {
      setSelectedSet(new Set());
    } else {
      setSelectedSet(new Set(operations.map((_, idx) => idx)));
    }
  };

  const handleApply = async () => {
    if (!draft || dependency.effectiveSelectedIndices.length === 0 || submitting) {
      return;
    }
    setSubmitting('apply');
    setError(null);
    try {
      const res = await applyMergeDraft(draft.id, dependency.effectiveSelectedIndices);
      onApplied(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menerapkan draf penggabungan.');
    } finally {
      setSubmitting(null);
    }
  };

  const handleReject = async () => {
    if (!draft || submitting) {
      return;
    }
    setSubmitting('reject');
    setError(null);
    try {
      await rejectMergeDraft(draft.id);
      onRejected(draft.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menolak draf penggabungan.');
    } finally {
      setSubmitting(null);
    }
  };

  const resolveLabel = (id: string) => nodeLabelById.get(id)?.label ?? tempLabelById.get(id) ?? id;

  return (
    <Dialog
      open={open && Boolean(draft)}
      onClose={() => {
        if (!submitting) {
          onClose();
        }
      }}
      title="Gabungkan dokumen ke peta"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            disabled={Boolean(submitting)}
            onClick={() => void handleReject()}
          >
            {submitting === 'reject' ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Menolak…</span>
              </>
            ) : (
              <span>Tolak draf</span>
            )}
          </Button>
          <Button
            type="button"
            disabled={Boolean(submitting) || dependency.effectiveSelectedIndices.length === 0}
            onClick={() => void handleApply()}
          >
            {submitting === 'apply' ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Menerapkan…</span>
              </>
            ) : (
              <span>Terapkan ({dependency.effectiveSelectedIndices.length})</span>
            )}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {documentName ? (
          <p className="text-muted-foreground text-xs font-medium">
            Sumber: <span className="text-foreground">{documentName}</span>
          </p>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}

        <label className="border-border bg-subtle flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm font-semibold">
          <input
            type="checkbox"
            checked={allSelected}
            disabled={Boolean(submitting)}
            onChange={toggleAll}
            className="accent-[var(--color-primary-600)]"
          />
          <span>
            Pilih semua ({dependency.effectiveSelectedIndices.length}/{selectableCount} operasi)
          </span>
        </label>

        {dependency.disabledIndices.size > 0 ? (
          <div className="border-border bg-subtle text-muted-foreground flex items-center gap-2 rounded-md border px-3 py-2 text-xs">
            <Lock className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{dependency.disabledIndices.size} operasi dilewati (tidak diterapkan).</span>
          </div>
        ) : null}

        <div className="max-h-[48vh] space-y-4 overflow-y-auto pr-1">
          {GROUP_META.map((group) => {
            const entries = operations
              .map((op, index) => ({ op, index }))
              .filter((entry) => entry.op.type === group.type);

            if (entries.length === 0) {
              return null;
            }

            return (
              <section key={group.type} className="space-y-2">
                <h3 className="text-muted-foreground text-[11px] font-semibold tracking-[0.44px] uppercase">
                  {group.title} ({entries.length})
                </h3>
                <ul className="space-y-2">
                  {entries.map(({ op, index }) => {
                    const isDisabled = dependency.disabledIndices.has(index);
                    const isChecked = selectedSet.has(index) && !isDisabled;
                    const disabledReason = dependency.disabledReasons.get(index);
                    const sourceOnlyNote = dependency.sourceOnlyNotes.get(index);
                    const noteText = disabledReason ?? sourceOnlyNote;
                    const noteId = noteText ? `merge-op-note-${index}` : undefined;

                    return (
                      <li
                        key={index}
                        className={cn(
                          'border-border bg-surface rounded-lg border p-3 text-xs transition-opacity',
                          isDisabled && 'opacity-50',
                        )}
                      >
                        <label className="flex cursor-pointer items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            disabled={isDisabled || Boolean(submitting)}
                            aria-describedby={noteId}
                            onChange={() => toggleIndex(index)}
                            className="mt-0.5 accent-[var(--color-primary-600)]"
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            {op.type === 'add_node' ? (
                              <>
                                <p className="text-foreground font-semibold break-words">
                                  + {op.label}{' '}
                                  <span className="text-muted-foreground font-normal">
                                    (induk: {resolveLabel(op.parent_id)})
                                  </span>
                                </p>
                                <p className="text-muted-foreground break-words">{op.detail}</p>
                              </>
                            ) : op.type === 'add_link' ? (
                              <p className="text-foreground font-medium break-words">
                                {resolveLabel(op.from)} → {resolveLabel(op.to)}{' '}
                                <span className="text-muted-foreground">({op.label})</span>
                              </p>
                            ) : op.type === 'extend_detail' ? (
                              <>
                                <p className="text-foreground font-semibold break-words">
                                  Perluas: {resolveLabel(op.node_id)}
                                </p>
                                {nodeLabelById.get(op.node_id)?.detail ? (
                                  <p className="text-muted-foreground break-words">
                                    Sebelumnya: {nodeLabelById.get(op.node_id)?.detail}
                                  </p>
                                ) : null}
                                <p className="text-foreground break-words">
                                  Tambahan: {op.additional_detail}
                                </p>
                              </>
                            ) : (
                              <>
                                <p className="text-foreground font-semibold break-words">
                                  Gabung ke: {resolveLabel(op.target_node_id)}
                                </p>
                                {op.additional_detail ? (
                                  <p className="text-foreground break-words">
                                    Tambahan: {op.additional_detail}
                                  </p>
                                ) : null}
                              </>
                            )}

                            {noteText ? (
                              <p
                                id={noteId}
                                className="text-muted-foreground flex items-center gap-1.5 italic"
                              >
                                {disabledReason ? (
                                  <Lock className="size-3.5 shrink-0" aria-hidden="true" />
                                ) : (
                                  <Info className="size-3.5 shrink-0" aria-hidden="true" />
                                )}
                                <span>{noteText}</span>
                              </p>
                            ) : null}
                          </div>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </Dialog>
  );
}
