import { Download, FileCode2, FileImage, FileJson, FileText, Loader2 } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import type { LayoutInput } from './layout';
import {
  buildExportJson,
  buildMapMarkdown,
  buildMapSvg,
  exportSvgToPngBlob,
  sanitizeExportFileName,
  triggerFileDownload,
  type MarkdownDocumentMeta,
} from './map-export';

export interface ExportDialogProps {
  open: boolean;
  sessionTitle: string;
  mapData: LayoutInput;
  documents?: readonly MarkdownDocumentMeta[];
  onClose: () => void;
  onExported: (formatLabel: string) => void;
}

export function ExportDialog({
  open,
  sessionTitle,
  mapData,
  documents = [],
  onClose,
  onExported,
}: ExportDialogProps) {
  const [exporting, setExporting] = useState<'png' | 'svg' | 'json' | 'md' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const baseName = sanitizeExportFileName(sessionTitle);

  const handleExport = async (format: 'png' | 'svg' | 'json' | 'md') => {
    if (exporting) {
      return;
    }
    setExporting(format);
    setError(null);
    try {
      if (format === 'md') {
        const md = buildMapMarkdown({ sessionTitle, mapData, documents });
        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
        triggerFileDownload(blob, `${baseName}.md`);
        onExported('Markdown');
        return;
      }

      if (format === 'json') {
        const payload = buildExportJson(sessionTitle, mapData);
        const blob = new Blob([JSON.stringify(payload, null, 2)], {
          type: 'application/json;charset=utf-8',
        });
        triggerFileDownload(blob, `${baseName}.json`);
        onExported('JSON');
        return;
      }

      const { svg, width, height } = buildMapSvg(sessionTitle, mapData);
      if (format === 'svg') {
        const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
        triggerFileDownload(blob, `${baseName}.svg`);
        onExported('SVG');
        return;
      }

      const pngBlob = await exportSvgToPngBlob(svg, width, height);
      triggerFileDownload(pngBlob, `${baseName}.png`);
      onExported('PNG');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengekspor peta.');
    } finally {
      setExporting(null);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!exporting) {
          onClose();
        }
      }}
      title="Ekspor peta konsep"
      footer={
        <Button type="button" variant="secondary" disabled={Boolean(exporting)} onClick={onClose}>
          Tutup
        </Button>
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
          Pilih format ekspor untuk seluruh peta konsep ({mapData.nodes.length} simpul).
        </p>

        <div className="grid gap-2.5">
          <Button
            type="button"
            variant="secondary"
            className="justify-between"
            disabled={Boolean(exporting)}
            onClick={() => void handleExport('png')}
          >
            <span className="flex items-center gap-2">
              <FileImage className="size-4" aria-hidden="true" />
              <span>Gambar PNG (resolusi tinggi)</span>
            </span>
            {exporting === 'png' ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="size-4" aria-hidden="true" />
            )}
          </Button>

          <Button
            type="button"
            variant="secondary"
            className="justify-between"
            disabled={Boolean(exporting)}
            onClick={() => void handleExport('svg')}
          >
            <span className="flex items-center gap-2">
              <FileCode2 className="size-4" aria-hidden="true" />
              <span>Vektor SVG (dapat diperbesar bebas)</span>
            </span>
            {exporting === 'svg' ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="size-4" aria-hidden="true" />
            )}
          </Button>

          <Button
            type="button"
            variant="secondary"
            className="justify-between"
            disabled={Boolean(exporting)}
            onClick={() => void handleExport('json')}
          >
            <span className="flex items-center gap-2">
              <FileJson className="size-4" aria-hidden="true" />
              <span>Data JSON (dapat diimpor kembali)</span>
            </span>
            {exporting === 'json' ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="size-4" aria-hidden="true" />
            )}
          </Button>

          <Button
            type="button"
            variant="secondary"
            className="justify-between"
            disabled={Boolean(exporting)}
            onClick={() => void handleExport('md')}
          >
            <span className="flex items-center gap-2">
              <FileText className="size-4" aria-hidden="true" />
              <span>Dokumen Markdown (.md)</span>
            </span>
            {exporting === 'md' ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="size-4" aria-hidden="true" />
            )}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
