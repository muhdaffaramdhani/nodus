import {
  MAX_IMPORT_JSON_BYTES,
  validateMapExportPayload,
  type ImportMapResponse,
} from '@nodus/shared';
import { FileJson, Info, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { importSessionFromJson } from '@/lib/api';

export interface ImportMapDialogProps {
  open: boolean;
  onClose: () => void;
  onImported: (
    result: ImportMapResponse & {
      session: ImportMapResponse['session'] & { document_count: number; node_count: number };
    },
  ) => void;
}

interface LocalPreview {
  fileName: string;
  title: string;
  nodesCount: number;
  linksCount: number;
  rawText: string;
}

export function ImportMapDialog({ open, onClose, onImported }: ImportMapDialogProps) {
  const [preview, setPreview] = useState<LocalPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setPreview(null);
      setError(null);
    }
  }, [open]);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    setPreview(null);
    setError(null);

    if (!file) {
      return;
    }

    if (file.size > MAX_IMPORT_JSON_BYTES) {
      setError('Ukuran berkas melebihi batas maksimal 2 MB.');
      return;
    }

    let rawText: string;
    try {
      rawText = await file.text();
    } catch {
      setError('Gagal membaca berkas.');
      return;
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      setError('Berkas bukan JSON yang valid.');
      return;
    }

    const validated = validateMapExportPayload(parsedJson);
    if (!validated.success) {
      setError(validated.error);
      return;
    }

    setPreview({
      fileName: file.name,
      title: validated.data.title,
      nodesCount: validated.data.nodes.length,
      linksCount: validated.data.links.length,
      rawText,
    });
  };

  const handleSubmit = async () => {
    if (!preview || submitting) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const result = await importSessionFromJson(preview.rawText);
      onImported(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengimpor peta dari JSON.');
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
      title="Impor peta dari JSON"
      footer={
        <>
          <Button type="button" variant="secondary" disabled={submitting} onClick={onClose}>
            Batal
          </Button>
          <Button
            type="button"
            disabled={!preview || submitting}
            onClick={() => void handleSubmit()}
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Mengimpor…</span>
              </>
            ) : (
              <span>Impor sesi baru</span>
            )}
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-xs">
        {error ? (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="import-json-file" className="text-foreground block font-semibold">
            Pilih berkas peta JSON (maksimal 2 MB)
          </label>
          <input
            id="import-json-file"
            type="file"
            accept=".json,application/json"
            disabled={submitting}
            onChange={(e) => void handleFileChange(e)}
            className="border-border bg-surface text-foreground file:bg-subtle file:text-foreground w-full rounded-md border p-2 text-xs file:mr-3 file:rounded file:border-0 file:px-3 file:py-1.5 file:font-medium"
          />
        </div>

        {preview ? (
          <div className="border-border bg-subtle flex items-start gap-2.5 rounded-md border p-3">
            <FileJson className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <p className="text-foreground truncate font-semibold">{preview.title}</p>
              <p className="text-muted-foreground truncate">Berkas: {preview.fileName}</p>
              <p className="text-muted-foreground">
                Pratinjau lokal: {preview.nodesCount} simpul, {preview.linksCount} hubungan (akan
                divalidasi ulang di server).
              </p>
            </div>
          </div>
        ) : null}

        <div className="border-border bg-subtle text-muted-foreground flex items-start gap-2 rounded-md border p-3">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Impor akan membuat sesi belajar baru. Seluruh simpul diimpor sebagai simpul manual tanpa
            sumber dokumen (edited_by_user = true), dan riwayat kuis tidak ikut diimpor.
          </p>
        </div>
      </div>
    </Dialog>
  );
}
