import { ChevronDown, ChevronUp, ChevronsLeft, ChevronsRight, Search, X } from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { cn } from '@/lib/utils';

export interface MapToolbarProps {
  searchInput: string;
  onSearchInputChange: (value: string) => void;
  onClearSearch: () => void;
  hasActiveSearch: boolean;
  matchCount: number;
  activeMatchIndex: number;
  onPrevMatch: () => void;
  onNextMatch: () => void;
  detailLevel: number;
  maxLevel: number;
  onDetailLevelChange: (level: number) => void;
  onExpandAll: () => void;
  onCollapseAll: () => void;
  className?: string;
}

export function MapToolbar({
  searchInput,
  onSearchInputChange,
  onClearSearch,
  hasActiveSearch,
  matchCount,
  activeMatchIndex,
  onPrevMatch,
  onNextMatch,
  detailLevel,
  maxLevel,
  onDetailLevelChange,
  onExpandAll,
  onCollapseAll,
  className,
}: MapToolbarProps) {
  const handleSearchKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter' && matchCount > 0) {
      event.preventDefault();
      if (event.shiftKey) {
        onPrevMatch();
      } else {
        onNextMatch();
      }
    } else if (event.key === 'Escape' && searchInput.length > 0) {
      event.preventDefault();
      onClearSearch();
    }
  };

  const sliderMax = Math.max(1, maxLevel);

  return (
    <div
      className={cn(
        'bg-surface border-border shadow-md flex flex-wrap items-center gap-3 rounded-lg border p-2',
        className ?? 'absolute top-4 left-4 z-10 max-w-[calc(100%-2rem)]',
      )}
      role="toolbar"
      aria-label="Kontrol peta konsep"
    >
      <div className="flex items-center gap-2">
        <div
          className={cn(
            'bg-subtle flex h-8 items-center gap-2 rounded-md border px-2.5 transition-colors',
            searchInput.length > 0
              ? 'border-[var(--color-primary-500)] ring-1 ring-[var(--color-primary-500)]'
              : 'border-border',
          )}
        >
          <Search className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={searchInput}
            onChange={(event) => onSearchInputChange(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Cari simpul…"
            aria-label="Cari simpul"
            className="text-foreground placeholder:text-muted-foreground w-36 bg-transparent text-sm focus:outline-none"
          />
          {searchInput.length > 0 ? (
            <button
              type="button"
              onClick={onClearSearch}
              aria-label="Hapus pencarian"
              className="text-muted-foreground hover:text-foreground rounded-sm p-0.5 focus-visible:outline-2 focus-visible:outline-primary"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {hasActiveSearch ? (
          <div className="flex items-center gap-1" aria-live="polite">
            {matchCount > 0 ? (
              <>
                <span className="text-muted-foreground min-w-[3rem] text-center text-xs font-medium tabular-nums">
                  {activeMatchIndex + 1}/{matchCount}
                </span>
                <button
                  type="button"
                  onClick={onPrevMatch}
                  aria-label="Hasil sebelumnya (Shift+Enter)"
                  title="Hasil sebelumnya (Shift+Enter)"
                  className="border-border-strong bg-surface text-foreground hover:bg-subtle flex size-7 items-center justify-center rounded-md border focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <ChevronUp className="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onNextMatch}
                  aria-label="Hasil berikutnya (Enter)"
                  title="Hasil berikutnya (Enter)"
                  className="border-border-strong bg-surface text-foreground hover:bg-subtle flex size-7 items-center justify-center rounded-md border focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                </button>
              </>
            ) : (
              <span className="text-muted-foreground px-1.5 text-xs font-medium">
                Tidak ada hasil
              </span>
            )}
          </div>
        ) : null}
      </div>

      <div className="bg-border h-6 w-px shrink-0" aria-hidden="true" />

      <div className="flex items-center gap-2.5">
        <label
          htmlFor="map-detail-level"
          className="text-muted-foreground text-xs font-medium whitespace-nowrap"
        >
          Tingkat detail
        </label>
        <input
          id="map-detail-level"
          type="range"
          min={1}
          max={sliderMax}
          step={1}
          value={Math.min(detailLevel, sliderMax)}
          onChange={(event) => onDetailLevelChange(Number(event.target.value))}
          disabled={sliderMax <= 1}
          className="h-1.5 w-28 cursor-pointer accent-[var(--color-primary-600)] disabled:cursor-not-allowed disabled:opacity-50"
        />
        <span className="text-foreground min-w-[1ch] text-sm font-semibold tabular-nums">
          {Math.min(detailLevel, sliderMax)}
        </span>
      </div>

      <div className="bg-border h-6 w-px shrink-0" aria-hidden="true" />

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onExpandAll}
          className="border-border-strong bg-surface text-foreground hover:bg-subtle flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-primary"
        >
          <ChevronsRight className="size-4" aria-hidden="true" />
          <span>Perluas</span>
        </button>
        <button
          type="button"
          onClick={onCollapseAll}
          className="border-border-strong bg-surface text-foreground hover:bg-subtle flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-primary"
        >
          <ChevronsLeft className="size-4" aria-hidden="true" />
          <span>Ciutkan</span>
        </button>
      </div>
    </div>
  );
}
