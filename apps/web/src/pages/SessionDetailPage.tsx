import { DEFAULT_MAX_UPLOAD_BYTES } from '@nodus/shared';
import type {
  ApplyMergeResponse,
  DeleteDocumentResponse,
  DeleteNodeResponse,
  MergeDraft,
  UpdateNodeRequest,
} from '@nodus/shared';
import { ArrowLeft, FileText, GitMerge, Pencil, Plus, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { DeleteDocumentDialog } from '@/components/documents/DeleteDocumentDialog';
import { DocumentList } from '@/components/documents/DocumentList';
import { UploadZone } from '@/components/documents/UploadZone';
import { AppHeader } from '@/components/layout/AppHeader';
import { AddLinkDialog } from '@/components/map/AddLinkDialog';
import { AddNodeDialog } from '@/components/map/AddNodeDialog';
import { DeleteNodeDialog } from '@/components/map/DeleteNodeDialog';
import { EditToolbar } from '@/components/map/EditToolbar';
import { MapCanvas } from '@/components/map/MapCanvas';
import { NodePanel } from '@/components/map/NodePanel';
import { NodePanelEdit } from '@/components/map/NodePanelEdit';
import { ResetLayoutDialog } from '@/components/map/ResetLayoutDialog';
import type { LayoutInput } from '@/components/map/layout';
import { getAncestorChain, getChildNodes, getRelatedNodes } from '@/components/map/node-details';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { MergePreviewDialog } from '@/components/merge/MergePreviewDialog';
import { QuizSetupDialog } from '@/components/quiz/QuizSetupDialog';
import { DraftBanner } from '@/components/workspace/DraftBanner';
import { MobileBottomSheet } from '@/components/workspace/MobileBottomSheet';
import {
  OfflineBanner,
  WorkspaceEmptyState,
  WorkspaceErrorState,
  WorkspaceLoadingState,
} from '@/components/workspace/WorkspaceStates';
import { useSessionPolling } from '@/hooks/useSessionPolling';
import {
  createManualLink,
  createManualNode,
  deleteManualLink,
  getAttemptResult,
  getSession,
  getSessionMap,
  listDocuments,
  listPendingMergeDrafts,
  resetSessionLayout,
  retryWrongQuestions,
  updateNode,
  updateNodePosition,
  uploadDocument,
  type DocumentItem,
  type SessionItem,
} from '@/lib/api';

export function SessionDetailPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightAttemptId = searchParams.get('highlightAttempt');
  const navigate = useNavigate();
  const [session, setSession] = useState<SessionItem | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [mapData, setMapData] = useState<LayoutInput | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [maxUploadBytes, setMaxUploadBytes] = useState(DEFAULT_MAX_UPLOAD_BYTES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [docsSheetOpen, setDocsSheetOpen] = useState(false);
  const [draftDismissed, setDraftDismissed] = useState(false);
  const [quizSetupOpen, setQuizSetupOpen] = useState(false);
  const [quizTargetNodeId, setQuizTargetNodeId] = useState<string | null>(null);
  const [highlightedWrongNodeIds, setHighlightedWrongNodeIds] = useState<string[]>([]);
  const [retryingWrong, setRetryingWrong] = useState(false);
  const [pendingDrafts, setPendingDrafts] = useState<MergeDraft[]>([]);
  const [mergeDialogOpen, setMergeDialogOpen] = useState(false);
  const [newNodeIds, setNewNodeIds] = useState<string[]>(() => {
    if (!sessionId || typeof window === 'undefined') {
      return [];
    }
    try {
      const raw = window.localStorage.getItem(`nodus:new-nodes:${sessionId}`);
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
    } catch {
      return [];
    }
  });

  const activeSessionRef = useRef(sessionId);
  activeSessionRef.current = sessionId;
  const [pendingDeleteDocId, setPendingDeleteDocId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [focusLabelTrigger, setFocusLabelTrigger] = useState(0);
  const [addNodeMode, setAddNodeMode] = useState<'child' | 'sibling' | null>(null);
  const [deleteNodeId, setDeleteNodeId] = useState<string | null>(null);
  const [linkDraft, setLinkDraft] = useState<{ fromId: string; toId: string | null } | null>(null);
  const [resetLayoutOpen, setResetLayoutOpen] = useState(false);

  const loadData = useCallback(async () => {
    if (!sessionId) {
      return;
    }
    const requestSessionId = sessionId;
    setLoading(true);
    setError(null);
    setSelectedNodeId(null);
    setMapData(null);
    setDraftDismissed(false);

    try {
      const [sess, docsRes, mapRes, draftsRes] = await Promise.all([
        getSession(requestSessionId),
        listDocuments(requestSessionId),
        getSessionMap(requestSessionId),
        listPendingMergeDrafts(requestSessionId),
      ]);
      if (activeSessionRef.current !== requestSessionId) {
        return;
      }
      setSession(sess);
      setDocuments(docsRes.documents);
      setMaxUploadBytes(docsRes.limits.max_upload_bytes);
      setPendingDrafts(draftsRes);
      setMapData(mapRes.nodes.length > 0 ? { nodes: mapRes.nodes, links: mapRes.links } : null);
    } catch (err) {
      if (activeSessionRef.current !== requestSessionId) {
        return;
      }
      setError(err instanceof Error ? err.message : 'Gagal memuat sesi.');
    } finally {
      if (activeSessionRef.current === requestSessionId) {
        setLoading(false);
      }
    }
  }, [sessionId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  useEffect(() => {
    if (!highlightAttemptId || !sessionId) {
      setHighlightedWrongNodeIds([]);
      return;
    }

    let cancelled = false;
    const loadHighlight = async () => {
      try {
        const attempt = await getAttemptResult(highlightAttemptId);
        if (!cancelled && attempt.session_id === sessionId) {
          setHighlightedWrongNodeIds(attempt.wrong_node_ids);
        }
      } catch {
        if (!cancelled) {
          setHighlightedWrongNodeIds([]);
        }
      }
    };
    void loadHighlight();
    return () => {
      cancelled = true;
    };
  }, [highlightAttemptId, sessionId]);

  const handleClearHighlight = useCallback(() => {
    setHighlightedWrongNodeIds([]);
    if (searchParams.has('highlightAttempt')) {
      const next = new URLSearchParams(searchParams);
      next.delete('highlightAttempt');
      setSearchParams(next, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const handleRetryWrongFromMap = useCallback(async () => {
    if (!highlightAttemptId || !sessionId || retryingWrong) {
      return;
    }
    setRetryingWrong(true);
    try {
      const res = await retryWrongQuestions(highlightAttemptId);
      void navigate(`/sessions/${sessionId}/quiz/${res.quiz_id}`);
    } finally {
      setRetryingWrong(false);
    }
  }, [highlightAttemptId, sessionId, retryingWrong, navigate]);

  const reloadMapOnly = useCallback(async () => {
    if (!sessionId) {
      return;
    }
    const requestSessionId = sessionId;
    try {
      const [mapRes, draftsRes] = await Promise.all([
        getSessionMap(requestSessionId),
        listPendingMergeDrafts(requestSessionId),
      ]);
      if (activeSessionRef.current !== requestSessionId) {
        return;
      }
      setPendingDrafts(draftsRes);
      setMapData(mapRes.nodes.length > 0 ? { nodes: mapRes.nodes, links: mapRes.links } : null);
    } catch {
      // Abaikan jika gagal memuat peta otomatis; user tetap bisa muat ulang
    }
  }, [sessionId]);

  const fetchDocumentsOnly = useCallback(async (sid: string) => {
    const res = await listDocuments(sid);
    return res.documents;
  }, []);

  const { isOffline } = useSessionPolling({
    sessionId,
    documents,
    fetchDocuments: fetchDocumentsOnly,
    onDocumentsUpdated: setDocuments,
    onReadyToLoadMap: () => {
      void reloadMapOnly();
    },
  });

  const handleUpload = async (file: File) => {
    if (!sessionId) {
      return;
    }
    const created = await uploadDocument(sessionId, file);
    setDocuments((prev) => [...prev, created]);
    setUploadOpen(false);
  };

  const handleDelete = async (documentId: string) => {
    setPendingDeleteDocId(documentId);
  };

  const handleDocumentDeleted = (result: DeleteDocumentResponse, documentId: string) => {
    setPendingDeleteDocId(null);
    setDocuments((prev) => prev.filter((d) => d.id !== documentId));
    if (selectedNodeId && result.deleted_node_ids.includes(selectedNodeId)) {
      setSelectedNodeId(null);
    }
    void reloadMapOnly();
  };

  const handleSaveNodeEdit = async (nodeId: string, payload: UpdateNodeRequest) => {
    const updated = await updateNode(nodeId, payload);
    setMapData((prev) =>
      prev
        ? {
            ...prev,
            nodes: prev.nodes.map((n) => (n.id === updated.id ? updated : n)),
          }
        : prev,
    );
  };

  const handleAddNodeSubmit = async (payload: { label: string; detail: string }) => {
    if (!sessionId || !selectedNode || !addNodeMode) {
      return;
    }
    const parentId = addNodeMode === 'child' ? selectedNode.id : selectedNode.parent_id;
    if (!parentId) {
      return;
    }
    const created = await createManualNode(sessionId, {
      parent_id: parentId,
      label: payload.label,
      detail: payload.detail,
    });
    setAddNodeMode(null);
    setSelectedNodeId(created.id);
    await reloadMapOnly();
  };

  const handleNodeDeleted = (result: DeleteNodeResponse) => {
    setDeleteNodeId(null);
    if (selectedNodeId && result.deleted_node_ids.includes(selectedNodeId)) {
      setSelectedNodeId(null);
    }
    void reloadMapOnly();
  };

  const handleNodeDragStop = useCallback(
    async (nodeId: string, pos: { x: number; y: number }) => {
      try {
        const updated = await updateNodePosition(nodeId, { pos_x: pos.x, pos_y: pos.y });
        setMapData((prev) =>
          prev
            ? {
                ...prev,
                nodes: prev.nodes.map((n) => (n.id === updated.id ? updated : n)),
              }
            : prev,
        );
      } catch {
        // Biarkan reload mengembalikan posisi tersimpan bila gagal
        void reloadMapOnly();
      }
    },
    [reloadMapOnly],
  );

  const handleAddLinkSubmit = async (payload: {
    from_node: string;
    to_node: string;
    label: string;
  }) => {
    if (!sessionId) {
      return;
    }
    const created = await createManualLink(sessionId, payload);
    setLinkDraft(null);
    setMapData((prev) => (prev ? { ...prev, links: [...(prev.links ?? []), created] } : prev));
  };

  const handleDeleteLink = useCallback(async (linkId: string) => {
    await deleteManualLink(linkId);
    setMapData((prev) =>
      prev ? { ...prev, links: (prev.links ?? []).filter((l) => l.id !== linkId) } : prev,
    );
  }, []);

  const handleResetLayoutConfirm = async () => {
    if (!sessionId) {
      return;
    }
    await resetSessionLayout(sessionId);
    setResetLayoutOpen(false);
    await reloadMapOnly();
  };

  const nodeById = useMemo(
    () => new Map((mapData?.nodes ?? []).map((node) => [node.id, node])),
    [mapData],
  );

  const docById = useMemo(() => new Map(documents.map((doc) => [doc.id, doc])), [documents]);

  const selectedNode = useMemo(
    () => (selectedNodeId ? (nodeById.get(selectedNodeId) ?? null) : null),
    [selectedNodeId, nodeById],
  );

  const ancestors = useMemo(
    () => (selectedNode ? getAncestorChain(nodeById, selectedNode.id) : []),
    [selectedNode, nodeById],
  );

  const childrenNodes = useMemo(
    () => (selectedNode && mapData ? getChildNodes(mapData.nodes, selectedNode.id) : []),
    [selectedNode, mapData],
  );

  const relatedNodes = useMemo(
    () =>
      selectedNode && mapData?.links
        ? getRelatedNodes(nodeById, mapData.links, selectedNode.id)
        : [],
    [selectedNode, mapData, nodeById],
  );

  const sourceDocument = selectedNode?.source_doc_id
    ? docById.get(selectedNode.source_doc_id)
    : undefined;

  const openQuizSetup = useCallback((nodeId: string | null) => {
    setQuizTargetNodeId(nodeId);
    setQuizSetupOpen(true);
  }, []);

  const handleClearNewBadges = useCallback(() => {
    setNewNodeIds([]);
    if (sessionId && typeof window !== 'undefined') {
      window.localStorage.removeItem(`nodus:new-nodes:${sessionId}`);
    }
  }, [sessionId]);

  const handleMergeApplied = useCallback(
    (result: ApplyMergeResponse) => {
      setMergeDialogOpen(false);
      if (result.created_node_ids.length > 0 && sessionId) {
        setNewNodeIds((prev) => {
          const merged = [...new Set([...prev, ...result.created_node_ids])];
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(`nodus:new-nodes:${sessionId}`, JSON.stringify(merged));
          }
          return merged;
        });
      }
      void reloadMapOnly();
    },
    [sessionId, reloadMapOnly],
  );

  const handleMergeRejected = useCallback((draftId: string) => {
    setMergeDialogOpen(false);
    setPendingDrafts((prev) => prev.filter((d) => d.id !== draftId));
  }, []);

  const hasMap = Boolean(mapData && mapData.nodes.length > 0);
  const activeDraft = pendingDrafts[0] ?? null;

  return (
    <div className="bg-background text-foreground flex h-screen flex-col overflow-hidden">
      <AppHeader />

      <div className="bg-surface border-border flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to="/sessions"
            className="text-muted-foreground hover:text-foreground inline-flex shrink-0 items-center gap-1.5 text-sm font-medium"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">Daftar Sesi</span>
          </Link>
          <span className="bg-border hidden h-4 w-px sm:inline-block" aria-hidden="true" />
          <h1 className="font-display text-foreground truncate text-base font-semibold sm:text-lg">
            {session?.title ?? 'Ruang Kerja Belajar'}
          </h1>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {activeDraft ? (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setMergeDialogOpen(true)}
            >
              <GitMerge className="size-4" aria-hidden="true" />
              <span>Tinjau draf ({activeDraft.operations_json.length})</span>
            </Button>
          ) : null}
          {hasMap ? (
            <>
              <Button
                type="button"
                variant={editMode ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setEditMode((v) => !v)}
              >
                <Pencil className="size-4" aria-hidden="true" />
                <span>{editMode ? 'Selesai edit' : 'Edit peta'}</span>
              </Button>
              <Button type="button" size="sm" onClick={() => openQuizSetup(null)}>
                <Sparkles className="size-4" aria-hidden="true" />
                <span>Latih sekarang</span>
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="shrink-0 md:hidden"
            onClick={() => setDocsSheetOpen(true)}
          >
            <FileText className="size-4" aria-hidden="true" />
            <span>Dokumen ({documents.length})</span>
          </Button>
        </div>
      </div>

      {isOffline ? <OfflineBanner /> : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <aside
          aria-label="Sidebar dokumen sesi"
          className="bg-surface border-border hidden w-[280px] shrink-0 flex-col gap-3 border-r p-4 md:flex"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-muted-foreground text-[11px] font-semibold tracking-[0.44px] uppercase">
              DOKUMEN ({documents.length})
            </h2>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto pr-0.5">
            <DocumentList documents={documents} onDelete={handleDelete} compact />
          </div>

          <Button
            type="button"
            variant="secondary"
            className="w-full shrink-0"
            onClick={() => setUploadOpen(true)}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Tambah dokumen</span>
          </Button>
        </aside>

        <main className="relative min-w-0 flex-1 overflow-hidden">
          {loading ? (
            <WorkspaceLoadingState />
          ) : error ? (
            <WorkspaceErrorState message={error} onRetry={() => void loadData()} />
          ) : hasMap && mapData ? (
            <>
              <MapCanvas
                data={mapData}
                selectedNodeId={selectedNodeId}
                onSelectNode={setSelectedNodeId}
                highlightedWrongNodeIds={highlightedWrongNodeIds}
                onClearHighlight={handleClearHighlight}
                onRetryWrong={() => void handleRetryWrongFromMap()}
                retryWrongLoading={retryingWrong}
                newNodeIds={newNodeIds}
                onClearNewBadges={handleClearNewBadges}
                editMode={editMode}
                onNodeDragStop={(nodeId, pos) => void handleNodeDragStop(nodeId, pos)}
                onConnectNodes={(fromId, toId) => setLinkDraft({ fromId, toId })}
                onDeleteLink={(linkId) => void handleDeleteLink(linkId)}
              />
              {editMode ? (
                <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex justify-center">
                  <div className="pointer-events-auto">
                    <EditToolbar
                      selectedNode={selectedNode}
                      totalNodesCount={mapData.nodes.length}
                      onAddChild={() => setAddNodeMode('child')}
                      onAddSibling={() => setAddNodeMode('sibling')}
                      onRename={() => setFocusLabelTrigger((n) => n + 1)}
                      onDelete={() => {
                        if (selectedNode && selectedNode.parent_id !== null) {
                          setDeleteNodeId(selectedNode.id);
                        }
                      }}
                      onConnect={() => {
                        if (selectedNode) {
                          setLinkDraft({ fromId: selectedNode.id, toId: null });
                        }
                      }}
                      onResetLayout={() => setResetLayoutOpen(true)}
                      onExitEdit={() => setEditMode(false)}
                    />
                  </div>
                </div>
              ) : null}
              {!draftDismissed ? (
                <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex justify-center">
                  <div className="pointer-events-auto w-full max-w-[776px]">
                    <DraftBanner onDismiss={() => setDraftDismissed(true)} />
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <WorkspaceEmptyState documents={documents} onOpenUpload={() => setUploadOpen(true)} />
          )}
        </main>

        {selectedNode ? (
          <div className="hidden h-full shrink-0 md:block">
            {editMode ? (
              <NodePanelEdit
                node={selectedNode}
                parentLabel={
                  selectedNode.parent_id
                    ? (nodeById.get(selectedNode.parent_id)?.label ?? null)
                    : null
                }
                focusLabelTrigger={focusLabelTrigger}
                onSave={handleSaveNodeEdit}
                onCancel={() => setEditMode(false)}
                onClose={() => setSelectedNodeId(null)}
              />
            ) : (
              <NodePanel
                node={selectedNode}
                ancestors={ancestors}
                childrenNodes={childrenNodes}
                relatedNodes={relatedNodes}
                sourceDocument={sourceDocument}
                onSelectNode={(id) => setSelectedNodeId(id)}
                onClose={() => setSelectedNodeId(null)}
                onPracticeNode={(id) => openQuizSetup(id)}
                onDeleteLink={editMode ? (linkId) => void handleDeleteLink(linkId) : undefined}
              />
            )}
          </div>
        ) : null}
      </div>

      {/* Bottom sheet mobile untuk detail simpul */}
      <MobileBottomSheet open={Boolean(selectedNode)} onClose={() => setSelectedNodeId(null)}>
        {selectedNode ? (
          editMode ? (
            <NodePanelEdit
              node={selectedNode}
              parentLabel={
                selectedNode.parent_id
                  ? (nodeById.get(selectedNode.parent_id)?.label ?? null)
                  : null
              }
              focusLabelTrigger={focusLabelTrigger}
              onSave={handleSaveNodeEdit}
              onCancel={() => setEditMode(false)}
              onClose={() => setSelectedNodeId(null)}
            />
          ) : (
            <NodePanel
              node={selectedNode}
              ancestors={ancestors}
              childrenNodes={childrenNodes}
              relatedNodes={relatedNodes}
              sourceDocument={sourceDocument}
              onSelectNode={(id) => setSelectedNodeId(id)}
              onClose={() => setSelectedNodeId(null)}
              onPracticeNode={(id) => openQuizSetup(id)}
              onDeleteLink={editMode ? (linkId) => void handleDeleteLink(linkId) : undefined}
            />
          )
        ) : null}
      </MobileBottomSheet>

      {/* Bottom sheet mobile untuk daftar dokumen */}
      <MobileBottomSheet
        open={docsSheetOpen}
        onClose={() => setDocsSheetOpen(false)}
        title={`Dokumen (${documents.length})`}
      >
        <div className="flex flex-col gap-3 p-4">
          <DocumentList documents={documents} onDelete={handleDelete} compact />
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            onClick={() => {
              setDocsSheetOpen(false);
              setUploadOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden="true" />
            <span>Tambah dokumen</span>
          </Button>
        </div>
      </MobileBottomSheet>

      <Dialog open={uploadOpen} onClose={() => setUploadOpen(false)} title="Unggah Dokumen Materi">
        <UploadZone maxBytes={maxUploadBytes} onUpload={handleUpload} />
      </Dialog>

      {sessionId && mapData ? (
        <QuizSetupDialog
          open={quizSetupOpen}
          onClose={() => setQuizSetupOpen(false)}
          sessionId={sessionId}
          nodes={mapData.nodes}
          initialNodeId={quizTargetNodeId}
          onQuizCreated={(quizId) => {
            setQuizSetupOpen(false);
            void navigate(`/sessions/${sessionId}/quiz/${quizId}`);
          }}
        />
      ) : null}

      {mapData ? (
        <MergePreviewDialog
          open={mergeDialogOpen}
          onClose={() => setMergeDialogOpen(false)}
          draft={activeDraft}
          documentName={activeDraft ? docById.get(activeDraft.document_id)?.file_name : undefined}
          existingNodes={mapData.nodes}
          onApplied={handleMergeApplied}
          onRejected={handleMergeRejected}
        />
      ) : null}

      <DeleteDocumentDialog
        open={Boolean(pendingDeleteDocId)}
        documentId={pendingDeleteDocId}
        documentName={pendingDeleteDocId ? docById.get(pendingDeleteDocId)?.file_name : undefined}
        onClose={() => setPendingDeleteDocId(null)}
        onDeleted={handleDocumentDeleted}
      />

      <AddNodeDialog
        open={Boolean(addNodeMode)}
        mode={addNodeMode ?? 'child'}
        targetLabel={selectedNode?.label}
        onClose={() => setAddNodeMode(null)}
        onSubmit={handleAddNodeSubmit}
      />

      <DeleteNodeDialog
        open={Boolean(deleteNodeId)}
        nodeId={deleteNodeId}
        nodeLabel={deleteNodeId ? nodeById.get(deleteNodeId)?.label : undefined}
        onClose={() => setDeleteNodeId(null)}
        onDeleted={handleNodeDeleted}
      />

      <AddLinkDialog
        open={Boolean(linkDraft)}
        fromNode={linkDraft ? (nodeById.get(linkDraft.fromId) ?? null) : null}
        initialToNodeId={linkDraft?.toId ?? null}
        allNodes={mapData?.nodes ?? []}
        onClose={() => setLinkDraft(null)}
        onSubmit={handleAddLinkSubmit}
      />

      <ResetLayoutDialog
        open={resetLayoutOpen}
        onClose={() => setResetLayoutOpen(false)}
        onConfirm={handleResetLayoutConfirm}
      />
    </div>
  );
}
