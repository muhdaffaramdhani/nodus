import dagre from '@dagrejs/dagre';
import type { Edge, Node } from '@xyflow/react';

export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 64;

export interface RawMapNode {
  id: string;
  parent_id: string | null;
  label: string;
  detail?: string;
  level: number;
  source_doc_id?: string | null;
  source_page?: number | null;
  edited_by_user?: boolean;
}

export interface RawMapLink {
  id: string;
  from_node: string;
  to_node: string;
  label: string;
}

export type NodeSearchState = 'normal' | 'match' | 'active-match' | 'dimmed';

export type ConceptNodeData = {
  label: string;
  level: number;
  detail?: string;
  sourcePage?: number | null;
  hasChildren?: boolean;
  isCollapsed?: boolean;
  hiddenDescendantsCount?: number;
  searchState?: NodeSearchState;
  quizWrong?: boolean;
  quizDimmed?: boolean;
  isNew?: boolean;
  onToggleCollapse?: (nodeId: string) => void;
};

export interface LayoutInput {
  nodes: readonly RawMapNode[];
  links?: readonly RawMapLink[];
}

export interface LayoutResult {
  nodes: Node<ConceptNodeData>[];
  edges: Edge[];
}

export function layoutGraphLeftToRight(input: LayoutInput): LayoutResult {
  const roots = input.nodes.filter((n) => n.parent_id === null);
  if (roots.length !== 1) {
    throw new Error(`Peta harus memiliki tepat 1 root, ditemukan ${roots.length}`);
  }

  const graph = new dagre.graphlib.Graph();
  graph.setDefaultEdgeLabel(() => ({}));
  graph.setGraph({
    rankdir: 'LR',
    nodesep: 28,
    ranksep: 72,
    marginx: 24,
    marginy: 24,
  });

  for (const node of input.nodes) {
    graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }

  const hierarchyEdges: Edge[] = [];
  for (const node of input.nodes) {
    if (node.parent_id !== null) {
      graph.setEdge(node.parent_id, node.id);
      hierarchyEdges.push({
        id: `tree-${node.parent_id}-${node.id}`,
        source: node.parent_id,
        target: node.id,
        type: 'smoothstep',
        style: {
          stroke: 'var(--color-border-strong)',
          strokeWidth: 1.5,
        },
      });
    }
  }

  dagre.layout(graph);

  const flowNodes: Node<ConceptNodeData>[] = input.nodes.map((node) => {
    const pos = graph.node(node.id) as { x: number; y: number };
    return {
      id: node.id,
      type: 'concept',
      position: {
        x: Math.round(pos.x - NODE_WIDTH / 2),
        y: Math.round(pos.y - NODE_HEIGHT / 2),
      },
      data: {
        label: node.label,
        level: node.level,
        detail: node.detail,
        sourcePage: node.source_page,
      },
    };
  });

  const crossEdges: Edge[] = (input.links ?? []).map((link) => ({
    id: `link-${link.id}`,
    source: link.from_node,
    target: link.to_node,
    label: link.label,
    type: 'smoothstep',
    style: {
      stroke: 'var(--color-primary-500)',
      strokeWidth: 1.5,
      strokeDasharray: '6 4',
    },
    labelStyle: {
      fill: 'var(--color-text-secondary)',
      fontSize: 11,
      fontWeight: 500,
    },
  }));

  return {
    nodes: flowNodes,
    edges: [...hierarchyEdges, ...crossEdges],
  };
}
