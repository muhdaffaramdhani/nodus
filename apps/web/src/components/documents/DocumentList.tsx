import type { DocumentStatus } from '@nodus/shared';
import { AlertTriangle, CheckCircle2, Clock, FileText, Loader2, Play, Trash2 } from 'lucide-react';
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
  onResume?: (documentId: string) => void;
  activeDocIds?: ReadonlySet<string>;
  compact?: boolean;
}

export function DocumentList({
  documents,
  onDelete,
  onResume,
  activeDocIds,
  compact = false,
}: DocumentListProps) {
  if (documents.length === 0) {
    return (
      <div className="rounded-lg border border-border bg-surface p-4 text-center text-xs text-muted-foreground">
        Belum ada dokumen di sesi ini.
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
            className={cn(
              'flex flex-col gap-2 rounded-lg border border-border bg-surface shadow-sm',
              compact ? 'p-3' : 'p-4',
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-subtle text-muted-foreground">
                  <FileText className="size-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p
                    className="truncate text-sm font-semibold text-foreground"
                    title={doc.file_name}
                  >
                    {doc.file_name}
                  </p>
                  <p className="text-xs text-muted-foreground uppercase">
                    {doc.file_type}
                    {doc.page_count
                      ? ` · ${doc.file_type === 'txt' || doc.file_type === 'docx' ? '± ' : ''}${doc.page_count} halaman`
                      : ''}
                  </p>
                </div>
              </div>

              <Button
                variant="ghost"
                size="icon"
                className="size-7 shrink-0"
                disabled={doc.status === 'processing'}
                title={doc.status === 'processing' ? 'Sedang diproses' : undefined}
                aria-label={`Hapus ${doc.file_name}`}
                onClick={() => void onDelete(doc.id)}
              >
                <Trash2 className="size-4 text-muted-foreground hover:text-red-600" />
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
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

              {onResume &&
              (doc.status === 'uploaded' ||
                doc.status === 'failed' ||
                (doc.status === 'processing' && !activeDocIds?.has(doc.id))) ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={() => onResume(doc.id)}
                >
                  <Play className="size-3" aria-hidden="true" />
                  <span>{doc.status === 'failed' ? 'Coba lagi' : 'Lanjutkan'}</span>
                </Button>
              ) : null}
            </div>

            {doc.status === 'processing' && (doc.total_chunks ?? 0) > 0 ? (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    Memproses bagian {doc.completed_chunks ?? 0} dari {doc.total_chunks}
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                  <div
                    className="h-full bg-primary transition-all"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round(
                          ((doc.completed_chunks ?? 0) / Math.max(1, doc.total_chunks ?? 1)) * 100,
                        ),
                      )}%`,
                    }}
                  />
                </div>
              </div>
            ) : null}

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
