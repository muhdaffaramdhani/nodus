import type { DocumentStatus } from '@nodus/shared';
import { AlertTriangle, CheckCircle2, Clock, FileText, Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { DocumentItem } from '@/lib/api';
import { cn } from '@/lib/utils';

const STATUS_META: Record<
  DocumentStatus,
  { label: string; className: string; Icon: typeof Clock }
> = {
  uploaded: {
    label: 'Diunggah',
    className: 'border-border bg-subtle text-muted-foreground',
    Icon: Clock,
  },
  processing: {
    label: 'Diproses',
    className: 'border-primary-soft-border bg-primary-soft-bg text-primary-soft-fg',
    Icon: Loader2,
  },
  ready: {
    label: 'Siap',
    className:
      'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300',
    Icon: CheckCircle2,
  },
  failed: {
    label: 'Gagal',
    className:
      'border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300',
    Icon: AlertTriangle,
  },
};

export interface DocumentListProps {
  documents: DocumentItem[];
  onDelete: (documentId: string) => Promise<void>;
}

export function DocumentList({ documents, onDelete }: DocumentListProps) {
  if (documents.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-surface p-6 text-center text-sm text-muted-foreground">
        Belum ada dokumen di sesi ini. Unggah dokumen pertama Anda di atas.
      </div>
    );
  }

  return (
    <ul className="space-y-3">
      {documents.map((doc) => {
        const meta = STATUS_META[doc.status] ?? STATUS_META.uploaded;
        const StatusIcon = meta.Icon;

        return (
          <li
            key={doc.id}
            className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4 shadow-sm"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-md bg-subtle text-muted-foreground">
                  <FileText className="size-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-foreground">{doc.file_name}</p>
                  <p className="text-xs text-muted-foreground uppercase">
                    {doc.file_type}
                    {doc.page_count
                      ? ` · ${doc.file_type === 'txt' || doc.file_type === 'docx' ? '± ' : ''}${doc.page_count} halaman`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium',
                    meta.className,
                  )}
                >
                  <StatusIcon
                    className={cn('size-3.5', doc.status === 'processing' && 'animate-spin')}
                    aria-hidden="true"
                  />
                  {meta.label}
                </span>

                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Hapus ${doc.file_name}`}
                  onClick={() => void onDelete(doc.id)}
                >
                  <Trash2 className="size-4 text-muted-foreground hover:text-red-600" />
                </Button>
              </div>
            </div>

            {doc.status === 'failed' && doc.error_message ? (
              <p className="rounded-md bg-red-50 px-3 py-1.5 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-300">
                {doc.error_message}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
