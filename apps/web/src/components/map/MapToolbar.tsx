import {
  ChevronDown,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react';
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
  const currentLevel = Math.min(detailLevel, sliderMax);

  return (
    <div
      className={cn(
        'bg-surface border-border flex flex-wrap items-center gap-1.5 rounded-xl border px-2 py-1.5 shadow-[var(--shadow-md)]',
        className ?? 'absolute top-3 left-1/2 z-10 max-w-[calc(100%-1.5rem)] -translate-x-1/2',
      )}
      role="toolbar"
      aria-label="Kontrol peta konsep"
    >
      <div className="flex items-center gap-1">
        <div
          className={cn(
            'bg-subtle/80 flex h-7 w-32 items-center gap-1.5 rounded-lg border px-2 transition-[width,border-color] duration-150 focus-within:w-44',
            searchInput.length > 0
              ? 'border-primary/60 ring-1 ring-primary/40'
              : 'border-transparent focus-within:border-border-strong',
          )}
        >
          <Search className="text-muted-foreground size-3.5 shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={searchInput}
            onChange={(event) => onSearchInputChange(event.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Cari simpul…"
            aria-label="Cari simpul"
            className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent text-xs focus:outline-none"
          />
          {searchInput.length > 0 ? (
            <button
              type="button"
              onClick={onClearSearch}
              aria-label="Hapus pencarian"
              className="text-muted-foreground hover:text-foreground rounded-sm p-0.5 focus-visible:outline-2 focus-visible:outline-primary"
            >
              <X className="size-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        {hasActiveSearch ? (
          <div className="flex items-center gap-0.5" aria-live="polite">
            {matchCount > 0 ? (
              <>
                <span className="text-muted-foreground min-w-[2.5rem] text-center text-[11px] font-medium tabular-nums">
                  {activeMatchIndex + 1}/{matchCount}
                </span>
                <button
                  type="button"
                  onClick={onPrevMatch}
                  aria-label="Hasil sebelumnya (Shift+Enter)"
                  title="Hasil sebelumnya (Shift+Enter)"
                  className="text-foreground hover:bg-subtle flex size-7 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <ChevronUp className="size-3.5" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={onNextMatch}
                  aria-label="Hasil berikutnya (Enter)"
                  title="Hasil berikutnya (Enter)"
                  className="text-foreground hover:bg-subtle flex size-7 items-center justify-center rounded-lg transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <ChevronDown className="size-3.5" aria-hidden="true" />
                </button>
              </>
            ) : (
              <span className="text-muted-foreground px-1.5 text-[11px] font-medium">0 hasil</span>
            )}
          </div>
        ) : null}
      </div>

      <div className="bg-border hidden h-4 w-px shrink-0 sm:block" aria-hidden="true" />

      <div className="flex items-center gap-1" role="group" aria-label="Tingkat kedalaman simpul">
        <span className="text-muted-foreground hidden px-1 text-[11px] font-medium sm:inline">
          Level
        </span>
        <div className="bg-subtle/80 flex h-7 items-center overflow-hidden rounded-lg border border-border">
          <button
            type="button"
            onClick={() => onDetailLevelChange(Math.max(1, currentLevel - 1))}
            disabled={currentLevel <= 1}
            aria-label="Kurangi tingkat detail"
            title="Kurangi tingkat detail"
            className="text-foreground hover:bg-surface flex h-full w-6 items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Minus className="size-3" aria-hidden="true" />
          </button>
          <span
            className="text-foreground min-w-[2.25rem] px-1 text-center text-xs font-semibold tabular-nums select-none"
            title={`Menampilkan hingga level ${currentLevel} dari ${sliderMax}`}
          >
            {currentLevel}/{sliderMax}
          </span>
          <button
            type="button"
            onClick={() => onDetailLevelChange(Math.min(sliderMax, currentLevel + 1))}
            disabled={currentLevel >= sliderMax}
            aria-label="Tambah tingkat detail"
            title="Tambah tingkat detail"
            className="text-foreground hover:bg-surface flex h-full w-6 items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus className="size-3" aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="bg-border hidden h-4 w-px shrink-0 sm:block" aria-hidden="true" />

      <div className="flex items-center gap-0.5">
        <button
          type="button"
          onClick={onExpandAll}
          title="Perluas semua cabang"
          className="text-foreground hover:bg-subtle flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary"
        >
          <ChevronsRight className="size-3.5 text-primary-soft-fg" aria-hidden="true" />
          <span>Perluas</span>
        </button>
        <button
          type="button"
          onClick={onCollapseAll}
          title="Ciutkan semua cabang"
          className="text-foreground hover:bg-subtle flex h-7 items-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary"
        >
          <ChevronsLeft className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <span>Ciutkan</span>
        </button>
      </div>
    </div>
  );
}
