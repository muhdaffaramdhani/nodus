import type { DeleteNodePreviewResponse, DeleteNodeResponse } from '@nodus/shared';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { deleteNode, getDeleteNodePreview } from '@/lib/api';

export interface DeleteNodeDialogProps {
  open: boolean;
  nodeId: string | null;
  nodeLabel?: string;
  onClose: () => void;
  onDeleted: (result: DeleteNodeResponse) => void;
}

export function DeleteNodeDialog({
  open,
  nodeId,
  nodeLabel,
  onClose,
  onDeleted,
}: DeleteNodeDialogProps) {
  const footerContainerRef = useRef<HTMLDivElement | null>(null);
  const [preview, setPreview] = useState<DeleteNodePreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => {
      footerContainerRef.current
        ?.querySelector<HTMLButtonElement>('[data-cancel-node-delete="true"]')
        ?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open || !nodeId) {
      setPreview(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setPreview(null);

    void getDeleteNodePreview(nodeId)
      .then((res) => {
        if (!cancelled) {
          setPreview(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat pratinjau hapus simpul.');
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [open, nodeId]);

  const handleConfirm = async () => {
    if (!nodeId || submitting || loading) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await deleteNode(nodeId);
      onDeleted(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus simpul.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open && Boolean(nodeId)}
      onClose={() => {
        if (!submitting) {
          onClose();
        }
      }}
      title="Hapus simpul"
      footer={
        <div ref={footerContainerRef} className="flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="secondary"
            data-cancel-node-delete="true"
            disabled={submitting}
            onClick={onClose}
          >
            Batal
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={loading || submitting || Boolean(!preview && error)}
            onClick={() => void handleConfirm()}
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Menghapus…</span>
              </>
            ) : (
              <span>Hapus simpul</span>
            )}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        <p className="text-foreground text-sm">
          Hapus simpul <span className="font-semibold">{preview?.label ?? nodeLabel ?? 'ini'}</span>
          ?
        </p>

        {error ? (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}

        {loading ? (
          <div className="text-muted-foreground flex items-center gap-2">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            <span>Menghitung keturunan simpul…</span>
          </div>
        ) : preview ? (
          <div className="border-border bg-subtle text-muted-foreground flex items-start gap-2 rounded-md border px-3 py-2.5">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
            <div className="space-y-1">
              <p>
                {preview.descendant_count > 0
                  ? `${preview.descendant_count} simpul keturunan di bawahnya akan ikut terhapus.`
                  : 'Simpul ini tidak memiliki keturunan.'}
              </p>
              {preview.edited_descendant_count > 0 ? (
                <p className="text-foreground font-medium">
                  {preview.edited_descendant_count} di antaranya berstatus sudah diedit pengguna.
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}
