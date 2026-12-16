import {
  MAX_DETAIL_CHARS,
  MAX_LABEL_CHARS,
  manualNodeDetailSchema,
  nodeLabelSchema,
} from '@nodus/shared';
import { Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';

export interface AddNodeDialogProps {
  open: boolean;
  mode: 'child' | 'sibling';
  targetLabel?: string;
  onClose: () => void;
  onSubmit: (payload: { label: string; detail: string }) => Promise<void>;
}

export function AddNodeDialog({ open, mode, targetLabel, onClose, onSubmit }: AddNodeDialogProps) {
  const [label, setLabel] = useState('');
  const [detail, setDetail] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setLabel('');
      setDetail('');
      setError(null);
    }
  }, [open]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) {
      return;
    }

    const parsedLabel = nodeLabelSchema.safeParse(label);
    if (!parsedLabel.success) {
      setError(parsedLabel.error.issues[0]?.message ?? 'Label tidak valid.');
      return;
    }

    const parsedDetail = manualNodeDetailSchema.safeParse(detail);
    if (!parsedDetail.success) {
      setError(parsedDetail.error.issues[0]?.message ?? 'Detail tidak valid.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ label: parsedLabel.data, detail: parsedDetail.data });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menambahkan simpul.');
    } finally {
      setSubmitting(false);
    }
  };

  const title = mode === 'child' ? 'Tambah simpul anak' : 'Tambah simpul saudara';

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!submitting) {
          onClose();
        }
      }}
      title={title}
      footer={
        <>
          <Button type="button" variant="secondary" disabled={submitting} onClick={onClose}>
            Batal
          </Button>
          <Button type="submit" form="add-node-form" disabled={submitting}>
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Menambahkan…</span>
              </>
            ) : (
              <span>Tambah simpul</span>
            )}
          </Button>
        </>
      }
    >
      <form id="add-node-form" onSubmit={(e) => void handleSubmit(e)} className="space-y-4 text-xs">
        {targetLabel ? (
          <p className="text-muted-foreground">
            {mode === 'child' ? 'Induk: ' : 'Sejajar dengan: '}
            <span className="text-foreground font-semibold">{targetLabel}</span>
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

        <div className="space-y-1.5">
          <label htmlFor="add-node-label" className="text-foreground block font-semibold">
            Label simpul
          </label>
          <Input
            id="add-node-label"
            autoFocus
            value={label}
            maxLength={MAX_LABEL_CHARS}
            disabled={submitting}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Contoh: Indeks Hash (1–6 kata)"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="add-node-detail" className="text-foreground block font-semibold">
            Detail (opsional)
          </label>
          <textarea
            id="add-node-detail"
            value={detail}
            maxLength={MAX_DETAIL_CHARS}
            disabled={submitting}
            onChange={(e) => setDetail(e.target.value)}
            rows={4}
            placeholder="Penjelasan konsep..."
            className="border-border bg-surface text-foreground placeholder:text-muted-foreground focus-visible:outline-primary w-full rounded-md border px-3 py-2 text-sm focus-visible:outline-2"
          />
        </div>
      </form>
    </Dialog>
  );
}
