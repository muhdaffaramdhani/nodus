import type {
  DeleteDocumentPreviewResponse,
  DeleteDocumentResponse,
  DeletePreviewNodeReason,
} from '@nodus/shared';
import { GitBranch, Info, Loader2, ShieldCheck, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { deleteDocument, getDocumentDeletePreview } from '@/lib/api';

export interface DeleteDocumentDialogProps {
  open: boolean;
  documentId: string | null;
  documentName?: string;
  onClose: () => void;
  onDeleted: (result: DeleteDocumentResponse, documentId: string) => void;
}

const RETAIN_REASON_LABEL: Record<DeletePreviewNodeReason, string> = {
  unique_to_document: 'hanya dari dokumen ini',
  merged_multi_source: 'gabungan dari dokumen lain',
  edited_by_user: 'sudah diedit pengguna',
  retained_as_root: 'dipertahankan sebagai akar peta',
  other_document_only: 'dari dokumen lain',
};

export function DeleteDocumentDialog({
  open,
  documentId,
  documentName,
  onClose,
  onDeleted,
}: DeleteDocumentDialogProps) {
  const footerContainerRef = useRef<HTMLDivElement | null>(null);
  const [preview, setPreview] = useState<DeleteDocumentPreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => {
      footerContainerRef.current
        ?.querySelector<HTMLButtonElement>('[data-cancel-delete="true"]')
        ?.focus();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [open]);

  useEffect(() => {
    if (!open || !documentId) {
      setPreview(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setPreview(null);

    void getDocumentDeletePreview(documentId)
      .then((res) => {
        if (!cancelled) {
          setPreview(res);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Gagal memuat pratinjau penghapusan.');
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
  }, [open, documentId]);

  const handleConfirm = async () => {
    if (!documentId || submitting || loading) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await deleteDocument(documentId);
      onDeleted(res, documentId);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus dokumen.');
    } finally {
      setSubmitting(false);
    }
  };

  const hasMapImpact =
    preview !== null &&
    (preview.nodes_to_delete.length > 0 ||
      preview.nodes_to_retain.length > 0 ||
      preview.nodes_to_reparent.length > 0);

  return (
    <Dialog
      open={open && Boolean(documentId)}
      onClose={() => {
        if (!submitting) {
          onClose();
        }
      }}
      title="Hapus dokumen dari peta"
      footer={
        <div ref={footerContainerRef} className="flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="secondary"
            data-cancel-delete="true"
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
              <span>Hapus dokumen</span>
            )}
          </Button>
        </div>
      }
    >
      <div className="space-y-4 text-xs">
        <p className="text-foreground text-sm">
          Anda yakin ingin menghapus{' '}
          <span className="font-semibold">
            {preview?.file_name ?? documentName ?? 'dokumen ini'}
          </span>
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
          <div className="text-muted-foreground flex items-center gap-2 py-2">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            <span>Menghitung dampak penghapusan…</span>
          </div>
        ) : preview ? (
          <>
            {!hasMapImpact ? (
              <div className="border-border bg-subtle text-muted-foreground flex items-start gap-2 rounded-md border px-3 py-2.5">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <p>
                  Dokumen ini belum memiliki simpul di peta. File dokumen
                  {preview.has_pending_draft
                    ? ' serta draf penggabungan yang belum diterapkan'
                    : ''}{' '}
                  akan ikut dihapus.
                </p>
              </div>
            ) : (
              <div className="max-h-[42vh] space-y-3 overflow-y-auto pr-1">
                {preview.nodes_to_delete.length > 0 ? (
                  <section aria-labelledby="delete-preview-removed" className="space-y-1.5">
                    <h3
                      id="delete-preview-removed"
                      className="text-foreground flex items-center gap-1.5 font-semibold"
                    >
                      <Trash2 className="size-3.5 shrink-0 text-red-600" aria-hidden="true" />
                      <span>Simpul yang akan dihapus ({preview.nodes_to_delete.length})</span>
                    </h3>
                    <ul className="border-border bg-subtle space-y-1 rounded-md border p-2.5">
                      {preview.nodes_to_delete.map((n) => (
                        <li key={n.id} className="text-foreground break-words">
                          • {n.label}
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {preview.nodes_to_retain.length > 0 ? (
                  <section aria-labelledby="delete-preview-retained" className="space-y-1.5">
                    <h3
                      id="delete-preview-retained"
                      className="text-foreground flex items-center gap-1.5 font-semibold"
                    >
                      <ShieldCheck
                        className="size-3.5 shrink-0 text-emerald-600"
                        aria-hidden="true"
                      />
                      <span>Simpul yang dipertahankan ({preview.nodes_to_retain.length})</span>
                    </h3>
                    <ul className="border-border bg-subtle space-y-1 rounded-md border p-2.5">
                      {preview.nodes_to_retain.map((n) => (
                        <li key={n.id} className="text-foreground break-words">
                          • {n.label}{' '}
                          <span className="text-muted-foreground">
                            ({RETAIN_REASON_LABEL[n.reason]})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {preview.nodes_to_reparent.length > 0 ? (
                  <section aria-labelledby="delete-preview-reparented" className="space-y-1.5">
                    <h3
                      id="delete-preview-reparented"
                      className="text-foreground flex items-center gap-1.5 font-semibold"
                    >
                      <GitBranch className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Simpul yang dipindahkan ({preview.nodes_to_reparent.length})</span>
                    </h3>
                    <ul className="border-border bg-subtle space-y-1 rounded-md border p-2.5">
                      {preview.nodes_to_reparent.map((n) => (
                        <li key={n.id} className="text-foreground break-words">
                          • {n.label}{' '}
                          <span className="text-muted-foreground">
                            (induk baru: {n.new_parent_label ?? 'akar peta'})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null}

                {preview.links_to_delete_count > 0 ||
                preview.questions_to_delete_count > 0 ||
                preview.affected_other_drafts_count > 0 ? (
                  <div className="border-border bg-subtle text-muted-foreground space-y-1 rounded-md border px-3 py-2">
                    {preview.links_to_delete_count > 0 ? (
                      <p>
                        • {preview.links_to_delete_count} hubungan lintas-cabang akan ikut dihapus.
                      </p>
                    ) : null}
                    {preview.questions_to_delete_count > 0 ? (
                      <p>
                        • {preview.questions_to_delete_count} soal kuis terkait simpul terhapus akan
                        dibersihkan.
                      </p>
                    ) : null}
                    {preview.affected_other_drafts_count > 0 ? (
                      <p>
                        • {preview.affected_other_drafts_count} draf penggabungan dokumen lain yang
                        merujuk simpul terhapus akan ditandai tidak valid.
                      </p>
                    ) : null}
                  </div>
                ) : null}

                {preview.extend_detail_caveat ? (
                  <div className="border-border bg-subtle text-muted-foreground flex items-start gap-2 rounded-md border px-3 py-2">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    <p>
                      Catatan: teks tambahan (extend_detail) dari dokumen ini yang sudah menempel
                      pada simpul gabungan tidak dapat dipisahkan secara otomatis.
                    </p>
                  </div>
                ) : null}
              </div>
            )}
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
