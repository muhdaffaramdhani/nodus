import { FolderPlus, Loader2, X } from 'lucide-react';
import { type FormEvent, useEffect, useId, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { splitDocumentToSession } from '@/lib/api';

export interface SplitSessionDialogProps {
  open: boolean;
  documentId: string | null;
  fileName: string;
  suggestedTitle: string;
  onClose: () => void;
  onCreated: (sessionId: string, documentId: string) => void;
}

export function SplitSessionDialog({
  open,
  documentId,
  fileName,
  suggestedTitle,
  onClose,
  onCreated,
}: SplitSessionDialogProps) {
  const titleId = useId();
  const inputId = useId();
  const [title, setTitle] = useState(suggestedTitle);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setTitle(suggestedTitle);
    setError(null);
    setSubmitting(false);
  }, [open, suggestedTitle]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, submitting, onClose]);

  if (!open || !documentId) {
    return null;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Judul sesi baru wajib diisi.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await splitDocumentToSession(documentId, trimmed);
      onCreated(res.session.id, res.document_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat sesi baru.');
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
    >
      <div className="w-full max-w-md rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-md)]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-info-border bg-info-bg text-info-fg">
              <FolderPlus className="size-4" aria-hidden="true" />
            </span>
            <div>
              <h2 id={titleId} className="font-display text-base font-semibold text-foreground">
                Topik Materi Berbeda
              </h2>
              <p className="text-xs text-muted-foreground">
                Tidak ada simpul baru yang cocok untuk sesi ini.
              </p>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup dialog"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>

        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          Materi pada <span className="font-medium text-foreground">{fileName}</span> membahas topik
          yang berbeda dari peta konsep sesi ini. Buat sesi baru agar dokumen ini langsung diproses
          menjadi peta konsep tersendiri.
        </p>

        <form onSubmit={handleSubmit} className="mt-4 flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={inputId} className="text-xs font-medium text-foreground">
              Judul sesi baru
            </label>
            <Input
              id={inputId}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={200}
              disabled={submitting}
              autoFocus
              placeholder="Contoh: Jaringan Komputer"
            />
          </div>

          {error ? (
            <p
              role="alert"
              className="rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
            >
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="secondary" onClick={onClose} disabled={submitting}>
              Tetap di Sesi Ini
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Membuat sesi...</span>
                </>
              ) : (
                <span>Buat Sesi Baru &amp; Bangun Peta</span>
              )}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
