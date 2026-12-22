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
  source_doc_ids?: string[];
  source_page?: number | null;
  edited_by_user?: boolean;
  pos_x?: number;
  pos_y?: number;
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
  docHighlighted?: boolean;
  docDimmed?: boolean;
  isNew?: boolean;
  showEditHandles?: boolean;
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

export function computeCrossEdgeHandles(
  fromPos: { x: number; y: number } | undefined,
  toPos: { x: number; y: number } | undefined,
): { sourceHandle: string; targetHandle: string } {
  if (!fromPos || !toPos) {
    return { sourceHandle: 'source-right', targetHandle: 'target-left' };
  }
  const dx = toPos.x - fromPos.x;
  const dy = toPos.y - fromPos.y;
  if (dx >= 60) {
    return { sourceHandle: 'source-right', targetHandle: 'target-left' };
  }
  if (dx <= -60) {
    return { sourceHandle: 'source-left', targetHandle: 'target-right' };
  }
  if (dy >= 0) {
    return { sourceHandle: 'source-bottom', targetHandle: 'target-top' };
  }
  return { sourceHandle: 'source-top', targetHandle: 'target-bottom' };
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
    nodesep: 36,
    ranksep: 156,
    marginx: 24,
    marginy: 24,
  });

  for (const node of input.nodes) {
    graph.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
  }

  const hierarchyEdges: Edge[] = [];
  const treeEdgePairs = new Set<string>();
  // Dagre rankdir LR menempatkan edge yang dimasukkan lebih dulu di posisi bawah,
  // sehingga kita masukkan edge ke graf dalam urutan terbalik agar anak pertama tampil di atas.
  for (let i = input.nodes.length - 1; i >= 0; i -= 1) {
    const node = input.nodes[i];
    if (node && node.parent_id !== null) {
      graph.setEdge(node.parent_id, node.id);
    }
  }
  for (const node of input.nodes) {
    if (node.parent_id !== null) {
      treeEdgePairs.add(`${node.parent_id}->${node.id}`);
      treeEdgePairs.add(`${node.id}->${node.parent_id}`);
      const isPrimaryBranch = node.level <= 1;
      hierarchyEdges.push({
        id: `tree-${node.parent_id}-${node.id}`,
        source: node.parent_id,
        target: node.id,
        type: 'default',
        selectable: false,
        deletable: false,
        focusable: false,
        style: {
          stroke: isPrimaryBranch ? 'var(--color-primary-500)' : 'var(--color-border-strong)',
          strokeWidth: isPrimaryBranch ? 2 : 1.5,
          opacity: isPrimaryBranch ? 0.55 : 0.85,
        },
      });
    }
  }

  dagre.layout(graph);

  const manualBoxes: Array<{ x: number; y: number }> = [];
  for (const node of input.nodes) {
    if (
      typeof node.pos_x === 'number' &&
      typeof node.pos_y === 'number' &&
      (node.pos_x !== 0 || node.pos_y !== 0)
    ) {
      manualBoxes.push({ x: node.pos_x, y: node.pos_y });
    }
  }

  const placedBoxes: Array<{ x: number; y: number }> = [...manualBoxes];
  const flowNodes: Node<ConceptNodeData>[] = input.nodes.map((node) => {
    const hasManualPos =
      typeof node.pos_x === 'number' &&
      typeof node.pos_y === 'number' &&
      (node.pos_x !== 0 || node.pos_y !== 0);

    let x: number;
    let y: number;

    if (hasManualPos && node.pos_x !== undefined && node.pos_y !== undefined) {
      x = Math.round(node.pos_x);
      y = Math.round(node.pos_y);
    } else {
      const pos = graph.node(node.id) as { x: number; y: number };
      x = Math.round(pos.x - NODE_WIDTH / 2);
      y = Math.round(pos.y - NODE_HEIGHT / 2);

      // Hindari menumpuk simpul baru di atas simpul yang sudah dipindahkan manual
      if (manualBoxes.length > 0) {
        while (
          placedBoxes.some(
            (b) => Math.abs(b.x - x) < NODE_WIDTH + 16 && Math.abs(b.y - y) < NODE_HEIGHT + 16,
          )
        ) {
          y += NODE_HEIGHT + 24;
        }
        placedBoxes.push({ x, y });
      }
    }

    return {
      id: node.id,
      type: 'concept',
      position: { x, y },
      data: {
        label: node.label,
        level: node.level,
        detail: node.detail,
        sourcePage: node.source_page,
      },
    };
  });

  const nodePosById = new Map(flowNodes.map((n) => [n.id, n.position]));

  const crossEdges: Edge[] = (input.links ?? [])
    .filter((link) => !treeEdgePairs.has(`${link.from_node}->${link.to_node}`))
    .map((link) => {
      const handles = computeCrossEdgeHandles(
        nodePosById.get(link.from_node),
        nodePosById.get(link.to_node),
      );
      return {
        id: `link-${link.id}`,
        source: link.from_node,
        target: link.to_node,
        sourceHandle: handles.sourceHandle,
        targetHandle: handles.targetHandle,
        label: link.label,
        type: 'default',
        data: { linkId: link.id, isCrossLink: true },
        style: {
          stroke: 'var(--color-primary-500)',
          strokeWidth: 1.5,
          strokeDasharray: '6 4',
        },
        labelStyle: {
          fill: 'var(--color-text-primary)',
          fontSize: 11,
          fontWeight: 500,
        },
        labelBgStyle: {
          fill: 'var(--color-bg-surface)',
          stroke: 'var(--color-border-default)',
          strokeWidth: 1,
          fillOpacity: 0.96,
        },
        labelBgPadding: [8, 4] as [number, number],
        labelBgBorderRadius: 6,
      };
    });

  return {
    nodes: flowNodes,
    edges: [...hierarchyEdges, ...crossEdges],
  };
}
