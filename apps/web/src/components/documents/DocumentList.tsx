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
    className: 'border-success-border bg-success-bg text-success-fg',
    Icon: CheckCircle2,
  },
  failed: {
    label: 'Gagal',
    className: 'border-danger-border bg-danger-bg text-danger-fg',
    Icon: AlertTriangle,
  },
};

export interface DocumentListProps {
  documents: DocumentItem[];
  onDelete: (documentId: string) => Promise<void>;
  onResume?: (documentId: string) => void;
  activeDocIds?: ReadonlySet<string>;
  selectedDocId?: string | null;
  onSelectDoc?: (documentId: string) => void;
  compact?: boolean;
}

export function DocumentList({
  documents,
  onDelete,
  onResume,
  activeDocIds,
  selectedDocId = null,
  onSelectDoc,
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
        const isActive = Boolean(activeDocIds?.has(doc.id));
        const effectiveStatus = isActive ? 'processing' : doc.status;
        const meta = STATUS_META[effectiveStatus] ?? STATUS_META.uploaded;
        const StatusIcon = meta.Icon;
        const isSelected = selectedDocId === doc.id;
        const isSelectable = Boolean(onSelectDoc && effectiveStatus === 'ready');

        return (
          <li
            key={doc.id}
            role={isSelectable ? 'button' : undefined}
            tabIndex={isSelectable ? 0 : undefined}
            aria-pressed={isSelectable ? isSelected : undefined}
            title={
              isSelectable
                ? isSelected
                  ? 'Klik untuk menampilkan semua simpul'
                  : 'Klik untuk menyorot simpul dari dokumen ini'
                : undefined
            }
            onClick={() => {
              if (isSelectable) {
                onSelectDoc?.(doc.id);
              }
            }}
            onKeyDown={(e) => {
              if (isSelectable && (e.key === 'Enter' || e.key === ' ')) {
                e.preventDefault();
                onSelectDoc?.(doc.id);
              }
            }}
            className={cn(
              'flex flex-col gap-2 rounded-lg border bg-surface shadow-sm transition-colors',
              isSelected
                ? 'border-2 border-primary bg-primary-soft-bg/25 ring-2 ring-primary/20'
                : 'border-border',
              isSelectable && 'cursor-pointer hover:border-primary/60',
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
                disabled={effectiveStatus === 'processing'}
                title={effectiveStatus === 'processing' ? 'Sedang diproses' : undefined}
                aria-label={`Hapus ${doc.file_name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  void onDelete(doc.id);
                }}
              >
                <Trash2 className="size-4 text-muted-foreground hover:text-danger-fg" />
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
                  className={cn('size-3.5', effectiveStatus === 'processing' && 'animate-spin')}
                  aria-hidden="true"
                />
                {meta.label}
              </span>

              {onResume &&
              !isActive &&
              (doc.status === 'uploaded' ||
                doc.status === 'failed' ||
                doc.status === 'processing') ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  className="h-7 px-2.5 text-xs"
                  onClick={(e) => {
                    e.stopPropagation();
                    onResume(doc.id);
                  }}
                >
                  <Play className="size-3" aria-hidden="true" />
                  <span>{doc.status === 'failed' ? 'Coba lagi' : 'Lanjutkan'}</span>
                </Button>
              ) : null}
            </div>

            {effectiveStatus === 'processing' ? (
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>
                    {(doc.total_chunks ?? 0) > 0
                      ? `Memproses bagian ${doc.completed_chunks ?? 0} dari ${doc.total_chunks}`
                      : 'Memulai pemrosesan dokumen...'}
                  </span>
                </div>
                {(doc.total_chunks ?? 0) > 0 ? (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                    <div
                      className="h-full bg-primary transition-all"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            ((doc.completed_chunks ?? 0) / Math.max(1, doc.total_chunks ?? 1)) *
                              100,
                          ),
                        )}%`,
                      }}
                    />
                  </div>
                ) : (
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
                    <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/70" />
                  </div>
                )}
              </div>
            ) : null}

            {doc.status === 'failed' && doc.error_message ? (
              <p className="rounded-md bg-danger-bg px-3 py-1.5 text-xs text-danger-fg">
                {doc.error_message}
              </p>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
