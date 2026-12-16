import { AlertTriangle, X } from 'lucide-react';

export interface DraftBannerProps {
  onDismiss?: () => void;
}

export function DraftBanner({ onDismiss }: DraftBannerProps) {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-md border border-[var(--color-status-warning-border)] bg-[var(--color-status-warning-bg)] px-4 py-2 text-sm font-semibold text-[var(--color-status-warning-fg)] shadow-sm"
    >
      <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1">Hasil AI adalah draf, mohon tinjau.</p>
      {onDismiss ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Tutup pemberitahuan draf"
          className="rounded-sm p-1 transition-opacity hover:opacity-75 focus-visible:outline-2 focus-visible:outline-primary"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
