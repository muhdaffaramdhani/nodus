import { Handle, Position, type NodeProps } from '@xyflow/react';
import { AlertTriangle, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { memo } from 'react';
import { cn } from '@/lib/utils';
import type { ConceptNodeData } from './layout';

function ConceptNodeInner({ id, data, selected }: NodeProps) {
  const nodeData = data as ConceptNodeData;
  const isRoot = nodeData.level === 0;
  const isLevel1 = nodeData.level === 1;
  const searchState = nodeData.searchState ?? 'normal';
  const isMatch = searchState === 'match' || searchState === 'active-match';
  const isActiveMatch = searchState === 'active-match';
  const isQuizWrong = Boolean(nodeData.quizWrong);
  const isDimmed = searchState === 'dimmed' || Boolean(nodeData.quizDimmed);
  const hiddenCount = nodeData.hiddenDescendantsCount ?? 0;
  const hasHiddenDescendants = hiddenCount > 0;
  const showToggle = Boolean(nodeData.hasChildren && nodeData.onToggleCollapse);
  const isCollapsedVisual = Boolean(nodeData.isCollapsed || hasHiddenDescendants);

  return (
    <div
      data-search-state={searchState}
      className={cn(
        'relative flex min-h-[64px] w-[220px] items-center gap-2 rounded-lg border p-3 transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        isMatch
          ? 'border-2 border-[var(--color-status-warning-solid)] bg-[var(--color-status-warning-bg)] text-foreground shadow-sm'
          : isQuizWrong
            ? 'border-2 border-[var(--color-status-danger-solid)] bg-[var(--color-status-danger-bg)] text-foreground shadow-sm motion-safe:animate-pulse'
            : isRoot
              ? 'border-[var(--color-primary-700)] bg-[var(--color-primary-600)] text-inverse-foreground shadow-sm'
              : selected
                ? 'border-2 border-primary bg-primary-soft-bg text-foreground shadow-md'
                : 'border-border bg-surface text-foreground shadow-sm',
        isActiveMatch && 'ring-2 ring-[var(--color-primary-500)] ring-offset-2',
        isRoot &&
          selected &&
          !isMatch &&
          !isQuizWrong &&
          'ring-2 ring-[var(--color-primary-500)] ring-offset-2',
        isDimmed && !isMatch && !isQuizWrong && 'opacity-55',
      )}
    >
      {nodeData.isNew ? (
        <span className="absolute -top-2.5 right-2.5 flex h-5 items-center justify-center rounded-full border border-[var(--color-status-info-border)] bg-[var(--color-status-info-bg)] px-2 text-[11px] font-semibold text-[var(--color-info-500)] shadow-xs">
          Baru
        </span>
      ) : null}

      {!isRoot ? (
        <span
          aria-hidden="true"
          className={cn(
            'absolute top-2 bottom-2 left-[-1px] w-1 rounded-[var(--radius-2xs)]',
            isLevel1 ? 'bg-[var(--color-primary-500)]' : 'bg-info',
          )}
        />
      ) : null}

      {nodeData.isNew ? (
        <span className="absolute -top-2.5 right-2.5 flex h-5 items-center justify-center rounded-full border border-[var(--color-status-info-border)] bg-[var(--color-status-info-bg)] px-2 text-[11px] font-semibold text-[var(--color-info-500)] shadow-xs">
          Baru
        </span>
      ) : null}

      {!isRoot || nodeData.showEditHandles ? (
        <Handle
          type="target"
          position={Position.Left}
          isConnectable={Boolean(nodeData.showEditHandles)}
          className={cn(
            '!size-2.5 !border-2 !border-surface !bg-[var(--color-primary-500)]',
            nodeData.showEditHandles ? 'opacity-100' : 'opacity-70',
          )}
        />
      ) : null}

      {isMatch ? (
        <Search
          className="size-3.5 shrink-0 text-[var(--color-status-warning-fg)]"
          aria-label="Cocok pencarian"
        />
      ) : null}

      {isQuizWrong ? (
        <AlertTriangle
          className="size-3.5 shrink-0 text-[var(--color-status-danger-fg)]"
          aria-label="Perlu dipelajari ulang"
        />
      ) : null}

      <p className="line-clamp-2 flex-1 text-sm leading-[18px] font-semibold break-words">
        {nodeData.label}
      </p>

      {hasHiddenDescendants ? (
        <span
          className="flex h-5 shrink-0 items-center justify-center rounded-full bg-[var(--color-status-primary-bg)] px-2 text-xs leading-4 font-medium text-[var(--color-status-primary-fg)]"
          title={`${hiddenCount} simpul tersembunyi`}
          aria-label={`${hiddenCount} simpul tersembunyi`}
        >
          {hiddenCount}
        </span>
      ) : null}

      {showToggle ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            nodeData.onToggleCollapse?.(id);
          }}
          aria-label={isCollapsedVisual ? `Perluas ${nodeData.label}` : `Ciutkan ${nodeData.label}`}
          aria-expanded={!isCollapsedVisual}
          className={cn(
            'flex size-6 shrink-0 items-center justify-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary',
            isRoot && !isMatch && !isQuizWrong
              ? 'bg-[var(--color-primary-700)] text-inverse-foreground hover:opacity-90'
              : 'bg-subtle text-foreground hover:bg-border',
          )}
        >
          {isCollapsedVisual ? (
            <ChevronRight className="size-4" aria-hidden="true" />
          ) : (
            <ChevronLeft className="size-4" aria-hidden="true" />
          )}
        </button>
      ) : null}

      <Handle
        type="source"
        position={Position.Right}
        isConnectable={Boolean(nodeData.showEditHandles)}
        className={cn(
          '!size-2.5 !border-2',
          nodeData.showEditHandles && '!size-3 ring-2 ring-[var(--color-primary-500)]/40',
          isRoot && !isMatch && !isQuizWrong
            ? '!border-[var(--color-primary-600)] !bg-surface'
            : '!border-surface !bg-[var(--color-primary-500)]',
        )}
      />
    </div>
  );
}

export const ConceptNode = memo(ConceptNodeInner);
