import { Loader2, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';

export interface ResetLayoutDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}

export function ResetLayoutDialog({ open, onClose, onConfirm }: ResetLayoutDialogProps) {
  const footerRef = useRef<HTMLDivElement | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
    const timer = window.setTimeout(() => {
      footerRef.current?.querySelector<HTMLButtonElement>('[data-cancel-reset="true"]')?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  const handleConfirm = async () => {
    if (submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onConfirm();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengatur ulang tata letak.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!submitting) {
          onClose();
        }
      }}
      title="Tata ulang otomatis"
      footer={
        <div ref={footerRef} className="flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="secondary"
            data-cancel-reset="true"
            disabled={submitting}
            onClick={onClose}
          >
            Batal
          </Button>
          <Button type="button" disabled={submitting} onClick={() => void handleConfirm()}>
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Mengatur ulang…</span>
              </>
            ) : (
              <>
                <RotateCcw className="size-4" aria-hidden="true" />
                <span>Tata ulang</span>
              </>
            )}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-xs">
        {error ? (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}
        <p className="text-muted-foreground text-sm">
          Semua posisi simpul yang dipindahkan secara manual akan dihapus dan peta ditata ulang
          otomatis dari kiri ke kanan.
        </p>
      </div>
    </Dialog>
  );
}
