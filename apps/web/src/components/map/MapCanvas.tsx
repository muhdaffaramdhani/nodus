import {
  Background,
  BackgroundVariant,
  MiniMap,
  ReactFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeTypes,
  type ReactFlowInstance,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AlertTriangle,
  Loader2,
  Map as MapIcon,
  Maximize2,
  Minus,
  Plus,
  Redo2,
  RotateCcw,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { ConceptNode } from './ConceptNode';
import { buildGraphIndex, computeVisibleGraph, getCollapsibleNodeIds } from './graph-filter';
import {
  computeCrossEdgeHandles,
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
const FIT_VIEW_PADDING = 0.34;

export interface MapCanvasProps {
  data: LayoutInput;
  selectedNodeId?: string | null;
  onSelectNode?: (nodeId: string | null) => void;
  highlightedWrongNodeIds?: readonly string[];
  onClearHighlight?: () => void;
  onRetryWrong?: () => void;
  retryWrongLoading?: boolean;
  newNodeIds?: readonly string[];
  onClearNewBadges?: () => void;
  spotlightDocId?: string | null;
  spotlightDocName?: string | null;
  onClearSpotlight?: () => void;
  editMode?: boolean;
  editToolbar?: ReactNode;
  canUndo?: boolean;
  canRedo?: boolean;
  isHistorySyncing?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  onNodeDragStop?: (nodeId: string, position: { x: number; y: number }) => void;
  onConnectNodes?: (fromNodeId: string, toNodeId: string) => void;
  onDeleteLink?: (linkId: string) => void;
}

export function MapCanvas({
  data,
  selectedNodeId = null,
  onSelectNode,
  highlightedWrongNodeIds = [],
  onClearHighlight,
  onRetryWrong,
  retryWrongLoading = false,
  newNodeIds = [],
  onClearNewBadges,
  spotlightDocId = null,
  spotlightDocName = null,
  onClearSpotlight,
  editMode = false,
  editToolbar,
  canUndo = false,
  canRedo = false,
  isHistorySyncing = false,
  onUndo,
  onRedo,
  onNodeDragStop,
  onConnectNodes,
  onDeleteLink,
}: MapCanvasProps) {
  const graphIndex = useMemo(() => buildGraphIndex(data.nodes), [data.nodes]);

  const [collapsedIds, setCollapsedIds] = useState<Set<string>>(() => new Set());
  const [detailLevel, setDetailLevel] = useState<number>(() => Math.max(1, graphIndex.maxLevel));
  const [searchInput, setSearchInput] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [activeMatchIndex, setActiveMatchIndex] = useState(0);
  const [dragPositions, setDragPositions] = useState<Record<string, { x: number; y: number }>>({});
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [showMiniMap, setShowMiniMap] = useState<boolean>(() => {
    if (typeof window === 'undefined') {
      return true;
    }
    try {
      const saved = window.localStorage.getItem('nodus:show-minimap');
      if (saved === '0') {
        return false;
      }
      if (saved === '1') {
        return true;
      }
      return window.innerWidth >= 640;
    } catch {
      return true;
    }
  });

  const reactFlowRef = useRef<ReactFlowInstance<Node<ConceptNodeData>> | null>(null);
  const lastCanvasClickRef = useRef<string | null>(null);
  const pendingFocusNodeIdRef = useRef<string | null>(null);
  const lastHighlightedKeyRef = useRef<string>('');

  // Reset state interaksi saat dataset peta berganti
  useEffect(() => {
    setCollapsedIds(new Set());
    setDetailLevel(Math.max(1, graphIndex.maxLevel));
    setSearchInput('');
    setDebouncedQuery('');
    setActiveMatchIndex(0);
    setDragPositions({});
    setSelectedEdgeId(null);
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

  const highlightedSet = useMemo(() => new Set(highlightedWrongNodeIds), [highlightedWrongNodeIds]);

  const filtered = useMemo(
    () =>
      computeVisibleGraph(data, graphIndex, {
        collapsedIds,
        detailLevel: effectiveDetailLevel,
        searchQuery: debouncedQuery,
        highlightedNodeIds: highlightedSet,
      }),
    [data, graphIndex, collapsedIds, effectiveDetailLevel, debouncedQuery, highlightedSet],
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
  const visibleHighlightedSet = useMemo(
    () => new Set(filtered.visibleHighlightedIds),
    [filtered.visibleHighlightedIds],
  );
  const newNodeSet = useMemo(() => new Set(newNodeIds), [newNodeIds]);
  const hasQuizHighlight = filtered.visibleHighlightedIds.length > 0;
  const rawNodeById = useMemo(() => {
    const map = new Map<string, (typeof data.nodes)[number]>();
    for (const n of data.nodes) {
      map.set(n.id, n);
    }
    return map;
  }, [data.nodes]);
  const hasSpotlight = Boolean(spotlightDocId);

  const nodes = useMemo<Node<ConceptNodeData>[]>(() => {
    return layout.nodes.map((node) => {
      const children = graphIndex.childrenById.get(node.id);
      const hasChildren = Boolean(children && children.length > 0);
      const hiddenDescendantsCount = filtered.hiddenDescendantsById.get(node.id) ?? 0;
      const isQuizWrong = visibleHighlightedSet.has(node.id);
      const rawNode = rawNodeById.get(node.id);
      const isDocMatch =
        hasSpotlight &&
        spotlightDocId !== null &&
        (rawNode?.source_doc_id === spotlightDocId ||
          Boolean(rawNode?.source_doc_ids?.includes(spotlightDocId)));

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

      const overridePos = dragPositions[node.id];
      return {
        ...node,
        position: overridePos ?? node.position,
        selected: node.id === selectedNodeId,
        data: {
          ...node.data,
          hasChildren,
          isCollapsed: collapsedIds.has(node.id),
          hiddenDescendantsCount,
          searchState,
          quizWrong: isQuizWrong,
          quizDimmed: hasQuizHighlight && !isQuizWrong,
          docHighlighted: isDocMatch,
          docDimmed: hasSpotlight && !isDocMatch,
          isNew: newNodeSet.has(node.id),
          showEditHandles: Boolean(editMode),
          onToggleCollapse: handleToggleCollapse,
        },
      };
    });
  }, [
    layout.nodes,
    dragPositions,
    editMode,
    graphIndex.childrenById,
    filtered.hiddenDescendantsById,
    filtered.hasActiveSearch,
    activeMatchId,
    matchedSet,
    visibleHighlightedSet,
    hasQuizHighlight,
    rawNodeById,
    hasSpotlight,
    spotlightDocId,
    newNodeSet,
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

  // Geser viewport kanvas ke simpul yang disorot dari hasil kuis saat sorotan aktif
  useEffect(() => {
    const key = filtered.visibleHighlightedIds.join(',');
    if (!key) {
      lastHighlightedKeyRef.current = '';
      return;
    }
    if (!reactFlowRef.current || lastHighlightedKeyRef.current === key) {
      return;
    }
    const targetNodes = filtered.visibleHighlightedIds
      .filter((id) => nodes.some((n) => n.id === id))
      .map((id) => ({ id }));
    if (targetNodes.length === 0) {
      return;
    }
    lastHighlightedKeyRef.current = key;
    void reactFlowRef.current.fitView({
      nodes: targetNodes,
      duration: 350,
      padding: 0.35,
      maxZoom: 1.15,
    });
  }, [filtered.visibleHighlightedIds, nodes]);

  const edges = useMemo<Edge[]>(() => {
    const posById = new Map(nodes.map((n) => [n.id, n.position]));
    return layout.edges.map((edge) => {
      const isCross = edge.id.startsWith('link-');
      if (!isCross) {
        return { ...edge, selectable: false, deletable: false, focusable: false };
      }
      const handles = computeCrossEdgeHandles(posById.get(edge.source), posById.get(edge.target));
      const isSelected = Boolean(editMode && edge.id === selectedEdgeId);
      return {
        ...edge,
        sourceHandle: handles.sourceHandle,
        targetHandle: handles.targetHandle,
        selectable: Boolean(editMode),
        deletable: false,
        focusable: Boolean(editMode),
        selected: isSelected,
        style: {
          ...edge.style,
          strokeWidth: isSelected ? 2.5 : 1.5,
        },
      };
    });
  }, [layout.edges, nodes, editMode, selectedEdgeId]);

  const selectedCrossLinkId =
    editMode && selectedEdgeId && selectedEdgeId.startsWith('link-')
      ? selectedEdgeId.slice('link-'.length)
      : null;

  useEffect(() => {
    if (!editMode) {
      setSelectedEdgeId(null);
    }
  }, [editMode]);

  useEffect(() => {
    if (!selectedCrossLinkId || !onDeleteLink) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      e.preventDefault();
      onDeleteLink(selectedCrossLinkId);
      setSelectedEdgeId(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedCrossLinkId, onDeleteLink]);

  const handleNodeDrag = useCallback((_event: unknown, node: Node<ConceptNodeData>) => {
    setDragPositions((prev) => ({
      ...prev,
      [node.id]: { x: node.position.x, y: node.position.y },
    }));
  }, []);

  const handleConnect = useCallback(
    (conn: Connection) => {
      if (!editMode || !conn.source || !conn.target || conn.source === conn.target) {
        return;
      }
      onConnectNodes?.(conn.source, conn.target);
    },
    [editMode, onConnectNodes],
  );

  return (
    <div
      className="bg-background relative h-full w-full"
      role="region"
      aria-label="Kanvas peta konsep"
    >
      <div className="pointer-events-none absolute top-4 right-4 left-4 z-10 flex flex-col items-start gap-2">
        {hasQuizHighlight ? (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex flex-wrap items-center gap-3 rounded-xl border border-[var(--color-status-danger-border)] bg-[var(--color-status-danger-bg)] px-4 py-2 text-sm text-[var(--color-status-danger-fg)] shadow-md"
          >
            <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            <span className="font-semibold">
              {filtered.visibleHighlightedIds.length} simpul perlu dipelajari ulang
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {onRetryWrong ? (
                <Button type="button" size="sm" disabled={retryWrongLoading} onClick={onRetryWrong}>
                  {retryWrongLoading ? (
                    <>
                      <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                      <span>Menyiapkan…</span>
                    </>
                  ) : (
                    <>
                      <RotateCcw className="size-3.5" aria-hidden="true" />
                      <span>Ulangi soal yang salah</span>
                    </>
                  )}
                </Button>
              ) : null}
              {onClearHighlight ? (
                <Button type="button" variant="ghost" size="sm" onClick={onClearHighlight}>
                  <X className="size-3.5" aria-hidden="true" />
                  <span>Bersihkan sorotan</span>
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}

        {spotlightDocId && onClearSpotlight ? (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex items-center gap-2 rounded-lg border border-primary/40 bg-primary-soft-bg px-3 py-1.5 text-xs font-medium text-primary-soft-fg shadow-sm"
          >
            <span>Menyorot simpul dari: {spotlightDocName ?? 'Dokumen'}</span>
            <button
              type="button"
              onClick={onClearSpotlight}
              className="underline hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary"
            >
              Tampilkan semua
            </button>
          </div>
        ) : null}

        {newNodeIds.length > 0 && onClearNewBadges ? (
          <div
            role="status"
            aria-live="polite"
            className="pointer-events-auto flex items-center gap-2 rounded-lg border border-[var(--color-status-info-border)] bg-[var(--color-status-info-bg)] px-3 py-1.5 text-xs font-medium text-[var(--color-info-500)] shadow-sm"
          >
            <span>{newNodeIds.length} simpul baru ditambahkan</span>
            <button
              type="button"
              onClick={onClearNewBadges}
              className="underline hover:opacity-80 focus-visible:outline-2 focus-visible:outline-primary"
            >
              Bersihkan tanda
            </button>
          </div>
        ) : null}

        {selectedCrossLinkId && onDeleteLink ? (
          <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-[var(--color-status-danger-border)] bg-[var(--color-status-danger-bg)] px-3 py-1.5 text-xs text-[var(--color-status-danger-fg)] shadow-sm">
            <span>Hubungan dipilih</span>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => {
                onDeleteLink(selectedCrossLinkId);
                setSelectedEdgeId(null);
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>Hapus hubungan</span>
            </Button>
          </div>
        ) : null}

        <MapToolbar
          className="pointer-events-auto max-w-full"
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

        {editToolbar ? <div className="pointer-events-auto max-w-full">{editToolbar}</div> : null}
      </div>
      <ReactFlow
        nodes={nodes}
        edges={edges}
        nodeTypes={nodeTypes}
        onInit={(instance) => {
          reactFlowRef.current = instance;
          setZoomPercent(Math.round(instance.getZoom() * 100));
        }}
        onMove={(_event, viewport) => {
          setZoomPercent(Math.round(viewport.zoom * 100));
        }}
        onNodeDrag={editMode ? handleNodeDrag : undefined}
        onNodeDragStop={
          editMode && onNodeDragStop
            ? (_event, node) => {
                onNodeDragStop(node.id, {
                  x: Math.round(node.position.x),
                  y: Math.round(node.position.y),
                });
              }
            : undefined
        }
        onConnect={editMode ? handleConnect : undefined}
        onNodeClick={(_event, node) => {
          lastCanvasClickRef.current = node.id;
          setSelectedEdgeId(null);
          onSelectNode?.(node.id);
        }}
        onEdgeClick={(_event, edge) => {
          if (editMode && edge.id.startsWith('link-')) {
            setSelectedEdgeId(edge.id);
          }
        }}
        onPaneClick={() => {
          setSelectedEdgeId(null);
          onSelectNode?.(null);
        }}
        fitView
        fitViewOptions={{ padding: FIT_VIEW_PADDING }}
        minZoom={0.2}
        maxZoom={2}
        nodesDraggable={Boolean(editMode)}
        nodesConnectable={Boolean(editMode)}
        nodesFocusable
        edgesFocusable={Boolean(editMode)}
        proOptions={{ hideAttribution: true }}
      >
        <Background
          variant={BackgroundVariant.Dots}
          gap={20}
          size={1}
          color="var(--color-border-strong)"
        />
        {showMiniMap ? (
          <MiniMap
            pannable
            zoomable
            className="!right-3 !bottom-[56px] !m-0 !h-[88px] !w-[132px] sm:!h-[150px] sm:!w-[200px]"
            nodeColor={(node) => {
              const level = (node.data as { level?: number } | undefined)?.level ?? 1;
              return level === 0 ? 'var(--color-primary-600)' : 'var(--color-border-strong)';
            }}
          />
        ) : null}
      </ReactFlow>

      <div className="pointer-events-none absolute right-3 bottom-3 z-20 flex items-center gap-2">
        {onUndo && onRedo ? (
          <div className="pointer-events-auto flex h-9 items-center overflow-hidden rounded-lg border border-border bg-surface shadow-[var(--shadow-sm)]">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo || isHistorySyncing}
              aria-label="Urungkan"
              title="Urungkan (Ctrl+Z)"
              className="flex h-full w-9 items-center justify-center text-foreground transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Undo2 className="size-4" aria-hidden="true" />
            </button>
            <span className="h-4 w-px bg-border" aria-hidden="true" />
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo || isHistorySyncing}
              aria-label="Ulangi"
              title="Ulangi (Ctrl+Y)"
              className="flex h-full w-9 items-center justify-center text-foreground transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Redo2 className="size-4" aria-hidden="true" />
            </button>
          </div>
        ) : null}

        <div className="pointer-events-auto flex h-9 items-center overflow-hidden rounded-lg border border-border bg-surface shadow-[var(--shadow-sm)]">
          <button
            type="button"
            onClick={() => void reactFlowRef.current?.zoomOut({ duration: 150 })}
            aria-label="Perkecil peta"
            title="Perkecil"
            className="flex h-full w-8 items-center justify-center text-foreground transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Minus className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() =>
              void reactFlowRef.current?.fitView({ padding: FIT_VIEW_PADDING, duration: 200 })
            }
            aria-label={`Tingkat zoom ${zoomPercent} persen, klik untuk menyesuaikan tampilan`}
            title="Sesuaikan tampilan peta"
            className="flex h-full min-w-[46px] items-center justify-center px-1.5 text-xs font-medium text-foreground tabular-nums transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-primary"
          >
            {zoomPercent}%
          </button>
          <button
            type="button"
            onClick={() => void reactFlowRef.current?.zoomIn({ duration: 150 })}
            aria-label="Perbesar peta"
            title="Perbesar"
            className="flex h-full w-8 items-center justify-center text-foreground transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
          <span className="h-4 w-px bg-border" aria-hidden="true" />
          <button
            type="button"
            onClick={() =>
              void reactFlowRef.current?.fitView({ padding: FIT_VIEW_PADDING, duration: 200 })
            }
            aria-label="Pusatkan dan sesuaikan peta"
            title="Sesuaikan ke layar"
            className="flex h-full w-9 items-center justify-center text-foreground transition-colors hover:bg-subtle focus-visible:outline-2 focus-visible:outline-primary"
          >
            <Maximize2 className="size-3.5" aria-hidden="true" />
          </button>
          <span className="h-4 w-px bg-border" aria-hidden="true" />
          <button
            type="button"
            aria-pressed={showMiniMap}
            aria-label={showMiniMap ? 'Sembunyikan peta mini' : 'Tampilkan peta mini'}
            title={showMiniMap ? 'Sembunyikan peta mini' : 'Tampilkan peta mini'}
            onClick={() => {
              setShowMiniMap((prev) => {
                const next = !prev;
                try {
                  window.localStorage.setItem('nodus:show-minimap', next ? '1' : '0');
                } catch {
                  // abaikan jika storage tidak tersedia
                }
                return next;
              });
            }}
            className={`flex h-full w-9 items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-primary ${
              showMiniMap
                ? 'bg-primary-soft-bg text-primary-soft-fg'
                : 'text-muted-foreground hover:bg-subtle hover:text-foreground'
            }`}
          >
            <MapIcon className="size-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );
}
