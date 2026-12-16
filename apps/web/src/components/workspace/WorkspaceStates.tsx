import { AlertTriangle, FileUp, Loader2, Network, RefreshCw, WifiOff } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { DocumentItem } from '@/lib/api';

export function WorkspaceLoadingState() {
  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center gap-3 p-6 text-center"
      role="status"
      aria-live="polite"
    >
      <Loader2 className="text-primary size-8 animate-spin" aria-hidden="true" />
      <p className="text-muted-foreground text-sm font-medium">Memuat ruang kerja belajar…</p>
    </div>
  );
}

export interface WorkspaceErrorStateProps {
  message: string;
  onRetry: () => void;
}

export function WorkspaceErrorState({ message, onRetry }: WorkspaceErrorStateProps) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="flex size-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400">
        <AlertTriangle className="size-6" aria-hidden="true" />
      </div>
      <div className="max-w-md space-y-1">
        <h2 className="font-display text-foreground text-lg font-semibold">
          Gagal memuat ruang kerja
        </h2>
        <p className="text-muted-foreground text-sm">{message}</p>
      </div>
      <Button type="button" variant="secondary" onClick={onRetry}>
        <RefreshCw className="size-4" aria-hidden="true" />
        Muat ulang
      </Button>
    </div>
  );
}

export function OfflineBanner() {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 border-b border-[var(--color-status-warning-border)] bg-[var(--color-status-warning-bg)] px-4 py-2 text-xs font-medium text-[var(--color-status-warning-fg)]"
    >
      <WifiOff className="size-4 shrink-0" aria-hidden="true" />
      <span>
        Koneksi internet terputus (offline). Pembaruan status akan dilanjutkan otomatis saat
        tersambung kembali.
      </span>
    </div>
  );
}

export interface WorkspaceEmptyStateProps {
  documents: readonly DocumentItem[];
  onOpenUpload: () => void;
}

export function WorkspaceEmptyState({ documents, onOpenUpload }: WorkspaceEmptyStateProps) {
  const pendingDocs = documents.filter((d) => d.status === 'uploaded' || d.status === 'processing');
  const failedDocs = documents.filter((d) => d.status === 'failed');

  if (pendingDocs.length > 0) {
    return (
      <div
        className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center"
        role="status"
        aria-live="polite"
      >
        <div className="bg-primary-soft-bg text-primary flex size-12 items-center justify-center rounded-full">
          <Loader2 className="size-6 animate-spin" aria-hidden="true" />
        </div>
        <div className="max-w-md space-y-1.5">
          <h2 className="font-display text-foreground text-lg font-semibold">
            Menyusun peta konsep…
          </h2>
          <p className="text-muted-foreground text-sm">
            {pendingDocs.length} dokumen sedang diekstrak dan diproses menjadi simpul konsep.
          </p>
        </div>
      </div>
    );
  }

  if (documents.length > 0 && failedDocs.length === documents.length) {
    const firstError = failedDocs[0]?.error_message ?? 'Dokumen gagal diproses.';
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center">
        <div className="flex size-12 items-center justify-center rounded-full bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400">
          <AlertTriangle className="size-6" aria-hidden="true" />
        </div>
        <div className="max-w-md space-y-1.5">
          <h2 className="font-display text-foreground text-lg font-semibold">
            Ekstraksi dokumen gagal
          </h2>
          <p className="text-muted-foreground text-sm">{firstError}</p>
        </div>
        <Button type="button" onClick={onOpenUpload}>
          <FileUp className="size-4" aria-hidden="true" />
          Unggah dokumen lain
        </Button>
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="bg-primary-soft-bg text-primary flex size-12 items-center justify-center rounded-full">
        <Network className="size-6" aria-hidden="true" />
      </div>
      <div className="max-w-md space-y-1.5">
        <h2 className="font-display text-foreground text-lg font-semibold">
          Belum ada peta konsep
        </h2>
        <p className="text-muted-foreground text-sm">
          Unggah materi belajar (PDF, DOCX, PPTX, TXT, atau gambar) untuk membuat peta konsep secara
          otomatis.
        </p>
      </div>
      <Button type="button" onClick={onOpenUpload}>
        <FileUp className="size-4" aria-hidden="true" />
        Unggah dokumen
      </Button>
    </div>
  );
}
