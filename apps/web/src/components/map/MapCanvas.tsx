import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useMemo } from 'react';
import { ConceptNode } from './ConceptNode';
import { layoutGraphLeftToRight, type LayoutInput } from './layout';

// Didefinisikan di luar komponen agar referensi tidak berubah antar-render
const nodeTypes: NodeTypes = {
  concept: ConceptNode,
};

export interface MapCanvasProps {
  data: LayoutInput;
}

export function MapCanvas({ data }: MapCanvasProps) {
  const { nodes, edges } = useMemo(() => layoutGraphLeftToRight(data), [data]);

  return (
    <div className="h-full w-full bg-background" role="region" aria-label="Kanvas peta konsep">
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        fitView
        fitViewOptions={{ padding: 0.2 }}
        minZoom={0.2}
        maxZoom={2}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable
        edgesFocusable
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="var(--color-border-strong)"
        />
        <Controls showInteractive={false} />
        <MiniMap
          pannable
          zoomable
          nodeColor={(node) => {
            const level = (node.data as { level?: number } | undefined)?.level ?? 1;
            return level === 0 ? 'var(--color-primary-600)' : 'var(--color-border-strong)';
          }}
        />
      </ReactFlow>
    </div>
  );
}
