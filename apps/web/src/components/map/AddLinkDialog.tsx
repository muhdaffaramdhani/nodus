import { MAX_LABEL_CHARS, createLinkRequestSchema } from '@nodus/shared';
import { Loader2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { RawMapNode } from './layout';

export interface AddLinkDialogProps {
  open: boolean;
  fromNode: RawMapNode | null;
  initialToNodeId?: string | null;
  allNodes: readonly RawMapNode[];
  onClose: () => void;
  onSubmit: (payload: { from_node: string; to_node: string; label: string }) => Promise<void>;
}

export function AddLinkDialog({
  open,
  fromNode,
  initialToNodeId = null,
  allNodes,
  onClose,
  onSubmit,
}: AddLinkDialogProps) {
  const candidates = useMemo(() => {
    if (!fromNode) {
      return [];
    }
    return allNodes.filter(
      (n) => n.id !== fromNode.id && n.parent_id !== fromNode.id && fromNode.parent_id !== n.id,
    );
  }, [allNodes, fromNode]);

  const [toNodeId, setToNodeId] = useState('');
  const [label, setLabel] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const defaultTarget =
      initialToNodeId && candidates.some((c) => c.id === initialToNodeId)
        ? initialToNodeId
        : (candidates[0]?.id ?? '');
    setToNodeId(defaultTarget);
    setLabel('');
    setError(null);
  }, [open, initialToNodeId, candidates]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fromNode || submitting) {
      return;
    }

    const parsed = createLinkRequestSchema.safeParse({
      from_node: fromNode.id,
      to_node: toNodeId,
      label,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Data hubungan tidak valid.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(parsed.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat hubungan.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open && Boolean(fromNode)}
      onClose={() => {
        if (!submitting) {
          onClose();
        }
      }}
      title="Hubungkan simpul"
      footer={
        <>
          <Button type="button" variant="secondary" disabled={submitting} onClick={onClose}>
            Batal
          </Button>
          <Button
            type="submit"
            form="add-link-form"
            disabled={submitting || candidates.length === 0}
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Menghubungkan…</span>
              </>
            ) : (
              <span>Buat hubungan</span>
            )}
          </Button>
        </>
      }
    >
      <form id="add-link-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
        {fromNode ? (
          <p className="text-muted-foreground">
            Dari: <span className="text-foreground font-semibold">{fromNode.label}</span>
          </p>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}

        {candidates.length === 0 ? (
          <p className="text-muted-foreground">
            Tidak ada simpul tujuan lain yang tersedia untuk dihubungkan.
          </p>
        ) : (
          <>
            <div className="space-y-1.5">
              <label htmlFor="link-target-select" className="text-foreground block font-semibold">
                Simpul tujuan
              </label>
              <select
                id="link-target-select"
                value={toNodeId}
                disabled={submitting}
                onChange={(e) => setToNodeId(e.target.value)}
                className="border-border bg-surface text-foreground focus-visible:outline-primary h-10 w-full rounded-md border px-3 text-sm focus-visible:outline-2"
              >
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="link-label-input" className="text-foreground block font-semibold">
                Label hubungan
              </label>
              <Input
                id="link-label-input"
                autoFocus
                value={label}
                maxLength={MAX_LABEL_CHARS}
                disabled={submitting}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Contoh: mendukung, prasyarat, terkait"
              />
            </div>
          </>
        )}
      </form>
    </Dialog>
  );
}
