import { Handle, Position, type NodeProps } from '@xyflow/react';
import { AlertTriangle, ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { memo } from 'react';
import { cn } from '@/lib/utils';
import type { ConceptNodeData } from './layout';

function ConceptNodeInner({ id, data, selected }: NodeProps) {
  const nodeData = data as ConceptNodeData;
  const isRoot = nodeData.level === 0;
  const isLevel1 = nodeData.level === 1;
  const isLevel2 = nodeData.level === 2;
  const isDeepLeaf = nodeData.level >= 3;
  const searchState = nodeData.searchState ?? 'normal';
  const isMatch = searchState === 'match' || searchState === 'active-match';
  const isActiveMatch = searchState === 'active-match';
  const isQuizWrong = Boolean(nodeData.quizWrong);
  const isDocHighlighted = Boolean(nodeData.docHighlighted);
  const isDimmed =
    searchState === 'dimmed' || Boolean(nodeData.quizDimmed) || Boolean(nodeData.docDimmed);
  const hiddenCount = nodeData.hiddenDescendantsCount ?? 0;
  const hasHiddenDescendants = hiddenCount > 0;
  const showToggle = Boolean(nodeData.hasChildren && nodeData.onToggleCollapse);
  const isCollapsedVisual = Boolean(nodeData.isCollapsed || hasHiddenDescendants);

  return (
    <div
      data-search-state={searchState}
      className={cn(
        'relative flex w-[220px] items-center gap-2 border transition-[border-color,background-color,box-shadow] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        isRoot
          ? 'min-h-[68px] rounded-xl px-4 py-3.5'
          : isDeepLeaf
            ? 'min-h-[48px] rounded-md px-3 py-2'
            : 'min-h-[60px] rounded-lg px-3.5 py-2.5',
        isMatch
          ? 'border-2 border-[var(--color-status-warning-solid)] bg-[var(--color-status-warning-bg)] text-foreground shadow-sm'
          : isQuizWrong
            ? 'border-2 border-[var(--color-status-danger-solid)] bg-[var(--color-status-danger-bg)] text-foreground shadow-sm motion-safe:animate-pulse'
            : isRoot
              ? 'border-[var(--color-primary-700)] bg-[var(--color-primary-600)] text-inverse-foreground shadow-[var(--shadow-md)]'
              : selected
                ? 'border-2 border-primary bg-primary-soft-bg text-foreground shadow-[var(--shadow-md)]'
                : isLevel1
                  ? 'border-border-strong bg-surface text-foreground shadow-[var(--shadow-sm)] hover:border-primary/60'
                  : isLevel2
                    ? 'border-border bg-surface text-foreground hover:border-border-strong'
                    : 'border-border bg-surface text-foreground hover:border-border-strong hover:bg-subtle',
        isDocHighlighted &&
          !isMatch &&
          !isQuizWrong &&
          'border-2 border-primary ring-2 ring-primary/40 shadow-[var(--shadow-md)]',
        isActiveMatch &&
          'ring-2 ring-[var(--color-primary-500)] ring-offset-2 ring-offset-background',
        isRoot &&
          selected &&
          !isMatch &&
          !isQuizWrong &&
          'ring-2 ring-[var(--color-primary-500)] ring-offset-2 ring-offset-background',
        isDimmed && !isMatch && !isQuizWrong && !isDocHighlighted && 'opacity-35',
      )}
    >
      {nodeData.isNew ? (
        <span className="absolute -top-2.5 right-2.5 flex h-5 items-center justify-center rounded-full border border-info-border bg-info-bg px-2 text-[11px] font-semibold text-info-fg shadow-xs">
          Baru
        </span>
      ) : null}

      {!isRoot ? (
        isDeepLeaf ? (
          <span
            aria-hidden="true"
            className="size-1.5 shrink-0 rounded-full bg-muted-foreground/70"
          />
        ) : (
          <span
            aria-hidden="true"
            className={cn(
              'absolute top-2 bottom-2 left-[-1px] rounded-[var(--radius-2xs)]',
              isLevel1 ? 'w-1.5 bg-[var(--color-primary-500)]' : 'w-1 bg-info',
            )}
          />
        )
      ) : null}

      {!isRoot || nodeData.showEditHandles ? (
        <Handle
          id="target-left"
          type="target"
          position={Position.Left}
          isConnectable={Boolean(nodeData.showEditHandles)}
          className={cn(
            '!size-2.5 !border-2 !border-surface !bg-[var(--color-primary-500)]',
            nodeData.showEditHandles ? 'opacity-100' : 'opacity-70',
          )}
        />
      ) : null}
      <Handle
        id="target-right"
        type="target"
        position={Position.Right}
        isConnectable={false}
        className="!pointer-events-none !size-1.5 !border-0 !bg-transparent !opacity-0"
      />
      <Handle
        id="target-top"
        type="target"
        position={Position.Top}
        isConnectable={false}
        className="!pointer-events-none !size-1.5 !border-0 !bg-transparent !opacity-0"
      />
      <Handle
        id="target-bottom"
        type="target"
        position={Position.Bottom}
        isConnectable={false}
        className="!pointer-events-none !size-1.5 !border-0 !bg-transparent !opacity-0"
      />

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

      <p
        className={cn(
          'line-clamp-2 flex-1 break-words',
          isRoot
            ? 'font-display text-[15px] leading-5 font-bold'
            : isLevel1
              ? 'text-sm leading-[18px] font-semibold'
              : isLevel2
                ? 'text-[13px] leading-[18px] font-medium'
                : 'text-xs leading-4 font-medium',
        )}
      >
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
        id="source-right"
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
      <Handle
        id="source-left"
        type="source"
        position={Position.Left}
        isConnectable={false}
        className="!pointer-events-none !size-1.5 !border-0 !bg-transparent !opacity-0"
      />
      <Handle
        id="source-top"
        type="source"
        position={Position.Top}
        isConnectable={false}
        className="!pointer-events-none !size-1.5 !border-0 !bg-transparent !opacity-0"
      />
      <Handle
        id="source-bottom"
        type="source"
        position={Position.Bottom}
        isConnectable={false}
        className="!pointer-events-none !size-1.5 !border-0 !bg-transparent !opacity-0"
      />
    </div>
  );
}

export const ConceptNode = memo(ConceptNodeInner);
