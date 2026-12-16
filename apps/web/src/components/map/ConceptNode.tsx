import { Handle, Position, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import { cn } from '@/lib/utils';
import type { ConceptNodeData } from './layout';

function ConceptNodeInner({ data, selected }: NodeProps) {
  const nodeData = data as ConceptNodeData;
  const isRoot = nodeData.level === 0;
  const isLevel1 = nodeData.level === 1;

  return (
    <div
      className={cn(
        'relative flex min-h-[64px] w-[220px] items-center gap-2 rounded-lg border p-3 transition-shadow focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        isRoot
          ? 'border-[var(--color-primary-700)] bg-[var(--color-primary-600)] text-inverse-foreground shadow-sm'
          : selected
            ? 'border-2 border-primary bg-primary-soft-bg text-foreground shadow-md'
            : 'border-border bg-surface text-foreground shadow-sm',
      )}
    >
      {!isRoot ? (
        <span
          aria-hidden="true"
          className={cn(
            'absolute top-2 bottom-2 left-[-1px] w-1 rounded-[var(--radius-2xs)]',
            isLevel1 ? 'bg-[var(--color-primary-500)]' : 'bg-info',
          )}
        />
      ) : null}

      {!isRoot ? (
        <Handle
          type="target"
          position={Position.Left}
          className="!size-2.5 !border-2 !border-surface !bg-[var(--color-primary-500)]"
        />
      ) : null}

      <p className="line-clamp-2 flex-1 text-sm leading-[18px] font-semibold break-words">
        {nodeData.label}
      </p>

      <Handle
        type="source"
        position={Position.Right}
        className={cn(
          '!size-2.5 !border-2',
          isRoot
            ? '!border-[var(--color-primary-600)] !bg-surface'
            : '!border-surface !bg-[var(--color-primary-500)]',
        )}
      />
    </div>
  );
}

export const ConceptNode = memo(ConceptNodeInner);
