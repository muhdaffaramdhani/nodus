import {
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  ReactFlow,
  type Node,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ConceptNode } from './ConceptNode';
import { buildGraphIndex, computeVisibleGraph, getCollapsibleNodeIds } from './graph-filter';
import {
  layoutGraphLeftToRight,
  type ConceptNodeData,
  type LayoutInput,
  type NodeSearchState,
} from './layout';
import { MapToolbar } from './MapToolbar';
import { computeRevealUpdate } from './node-details';

// Didefinisikan di luar komponen agar referensi tidak berubah antar-render
const nodeTypes: NodeTypes = {
  concept: ConceptNode,
};

const SEARCH_DEBOUNCE_MS = 200;

export interface MapCanvasProps {
  data: LayoutInput;
  selectedNodeId?: string | null;
  onSelectNode?: (nodeId: string | null) => void;
}

export function MapCanvas({ data, selectedNodeId = null, onSelectNode }: MapCanvasProps) {
  const graphIndex = useMemo(() => buildGraphIndex(data.nodes), [data.nodes]);

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [detailLevel, setDetailLevel] = useState<number>(() => Math.max(1, graphIndex.maxLevel));
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);

  const reactFlowRef = useRef<ReactFlowInstance<Node<ConceptNodeData>> | null>(null);
  const lastCanvasClickRef = useRef<string | null>(null);
  const pendingFocusNodeIdRef = useRef<string | null>(null);

  // Reset state interaksi saat dataset peta berganti
  useEffect(() => {
    setCollapsedIds(new Set());
    setDetailLevel(Math.max(1, graphIndex.maxLevel));
    setSearchInput('');
    setDebouncedQuery('');
    setActiveMatchIndex(0);
    lastCanvasClickRef.current = null;
    pendingFocusNodeIdRef.current = null;
  }, [data, graphIndex.maxLevel]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchInput);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const effectiveDetailLevel = Math.min(detailLevel, Math.max(1, graphIndex.maxLevel));

  // Saat simpul dipilih dari luar kanvas (chip Sub-konsep, Konsep Terkait, atau Breadcrumb),
  // buka leluhurnya secara permanen, naikkan level detail seperlunya, dan tandai untuk difokuskan.
  useEffect(() => {
    if (!selectedNodeId) {
      lastCanvasClickRef.current = null;
      return;
    }

    if (lastCanvasClickRef.current === selectedNodeId) {
      lastCanvasClickRef.current = null;
      return;
    }

    const { nextCollapsedIds, nextDetailLevel } = computeRevealUpdate(
      graphIndex.nodeById,
      selectedNodeId,
      collapsedIds,
      effectiveDetailLevel,
    );

    if (
      nextCollapsedIds.size !== collapsedIds.size ||
      [...collapsedIds].some((id) => !nextCollapsedIds.has(id))
    ) {
      setCollapsedIds(nextCollapsedIds);
    }
    if (nextDetailLevel !== effectiveDetailLevel) {
      setDetailLevel(nextDetailLevel);
    }

    pendingFocusNodeIdRef.current = selectedNodeId;
  }, [selectedNodeId, graphIndex.nodeById, collapsedIds, effectiveDetailLevel]);

  const filtered = useMemo(
    () =>
      computeVisibleGraph(data, graphIndex, {
        collapsedIds,
        detailLevel: effectiveDetailLevel,
        searchQuery: debouncedQuery,
      }),
    [data, graphIndex, collapsedIds, effectiveDetailLevel, debouncedQuery],
  );

  // Reset indeks hasil aktif saat daftar hasil pencarian berubah
  useEffect(() => {
    setActiveMatchIndex(0);
  }, [filtered.matchedIds]);

  const safeActiveIndex =
    filtered.matchedIds.length > 0 ? activeMatchIndex % filtered.matchedIds.length : 0;
  const activeMatchId =
    filtered.matchedIds.length > 0 ? filtered.matchedIds[safeActiveIndex] : null;

  const handleToggleCollapse = useCallback(
    (nodeId: string) => {
      const node = graphIndex.nodeById.get(nodeId);
      if (!node) {
        return;
      }
      const isCurrentlyCollapsed = collapsedIds.has(nodeId);
      if (isCurrentlyCollapsed) {
        setCollapsedIds((prev) => {
          const next = new Set(prev);
          next.delete(nodeId);
          return next;
        });
        return;
      }

      if (effectiveDetailLevel < node.level + 1) {
        setDetailLevel(node.level + 1);
        return;
      }

      setCollapsedIds((prev) => {
        const next = new Set(prev);
        next.add(nodeId);
        return next;
      });
    },
    [collapsedIds, effectiveDetailLevel, graphIndex.nodeById],
  );

  const handleExpandAll = useCallback(() => {
    setCollapsedIds(new Set());
    setDetailLevel(Math.max(1, graphIndex.maxLevel));
  }, [graphIndex.maxLevel]);

  const handleCollapseAll = useCallback(() => {
    const collapsible = getCollapsibleNodeIds(graphIndex, false);
    setCollapsedIds(new Set(collapsible));
  }, [graphIndex]);

  const handleClearSearch = useCallback(() => {
    setSearchInput('');
    setDebouncedQuery('');
    setActiveMatchIndex(0);
  }, []);

  const handleNextMatch = useCallback(() => {
    if (filtered.matchedIds.length === 0) {
      return;
    }
    setActiveMatchIndex((prev) => (prev + 1) % filtered.matchedIds.length);
  }, [filtered.matchedIds.length]);

  const handlePrevMatch = useCallback(() => {
    if (filtered.matchedIds.length === 0) {
      return;
    }
    setActiveMatchIndex(
      (prev) => (prev - 1 + filtered.matchedIds.length) % filtered.matchedIds.length,
    );
  }, [filtered.matchedIds.length]);

  const layout = useMemo(
    () =>
      layoutGraphLeftToRight({
        nodes: filtered.visibleNodes,
        links: filtered.visibleLinks,
      }),
    [filtered.visibleNodes, filtered.visibleLinks],
  );

  const matchedSet = useMemo(() => new Set(filtered.matchedIds), [filtered.matchedIds]);

  const nodes = useMemo<Node<ConceptNodeData>[]>(() => {
    return layout.nodes.map((node) => {
      const children = graphIndex.childrenById.get(node.id);
      const hasChildren = Boolean(children && children.length > 0);
      const hiddenDescendantsCount = filtered.hiddenDescendantsById.get(node.id) ?? 0;

      let searchState: NodeSearchState = 'normal';
      if (filtered.hasActiveSearch) {
        if (node.id === activeMatchId) {
          searchState = 'active-match';
        } else if (matchedSet.has(node.id)) {
          searchState = 'match';
        } else {
          searchState = 'dimmed';
        }
      }

      return {
        ...node,
        selected: node.id === selectedNodeId,
        data: {
          ...node.data,
          hasChildren,
          isCollapsed: collapsedIds.has(node.id),
          hiddenDescendantsCount,
          searchState,
          onToggleCollapse: handleToggleCollapse,
        },
      };
    });
  }, [
    layout.nodes,
    graphIndex.childrenById,
    filtered.hiddenDescendantsById,
    filtered.hasActiveSearch,
    activeMatchId,
    matchedSet,
    selectedNodeId,
    collapsedIds,
    handleToggleCollapse,
  ]);

  // Geser viewport kanvas ke simpul hasil pencarian yang aktif
  useEffect(() => {
    if (!activeMatchId || !reactFlowRef.current) {
      return;
    }
    const targetExists = nodes.some((n) => n.id === activeMatchId);
    if (!targetExists) {
      return;
    }
    void reactFlowRef.current.fitView({
      nodes: [{ id: activeMatchId }],
      duration: 300,
      padding: 0.45,
      maxZoom: 1.15,
    });
  }, [activeMatchId, nodes]);

  // Geser viewport kanvas ke simpul tujuan saat dipilih lewat chip di NodePanel
  useEffect(() => {
    const focusId = pendingFocusNodeIdRef.current;
    if (!focusId || !reactFlowRef.current) {
      return;
    }
    const targetExists = nodes.some((n) => n.id === focusId);
    if (!targetExists) {
      return;
    }
    pendingFocusNodeIdRef.current = null;
    void reactFlowRef.current.fitView({
      nodes: [{ id: focusId }],
      duration: 300,
      padding: 0.45,
      maxZoom: 1.15,
    });
  }, [nodes]);

  return (
    <div
      className="bg-background relative h-full w-full"
      role="region"
      aria-label="Kanvas peta konsep"
    >
      <MapToolbar
        searchInput={searchInput}
        onSearchInputChange={setSearchInput}
        onClearSearch={handleClearSearch}
        hasActiveSearch={filtered.hasActiveSearch}
        matchCount={filtered.matchedIds.length}
        activeMatchIndex={safeActiveIndex}
        onPrevMatch={handlePrevMatch}
        onNextMatch={handleNextMatch}
        detailLevel={effectiveDetailLevel}
        maxLevel={Math.max(1, graphIndex.maxLevel)}
        onDetailLevelChange={setDetailLevel}
        onExpandAll={handleExpandAll}
        onCollapseAll={handleCollapseAll}
      />
      <ReactFlow
        nodes={nodes}
        edges={layout.edges}
        nodeTypes={nodeTypes}
        onInit={(instance) => {
          reactFlowRef.current = instance;
        }}
        onNodeClick={(_event, node) => {
          lastCanvasClickRef.current = node.id;
          onSelectNode?.(node.id);
        }}
        onPaneClick={() => {
          onSelectNode?.(null);
        }}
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
