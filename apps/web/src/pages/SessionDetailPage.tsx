import { DEFAULT_MAX_UPLOAD_BYTES } from '@nodus/shared';
import type {
  ApplyMergeResponse,
  DeleteDocumentResponse,
  DeleteNodeResponse,
  MergeDraft,
  UpdateNodeRequest,
} from '@nodus/shared';
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileText,
  GitMerge,
  History,
  Layers,
  Pencil,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { DeleteDocumentDialog } from '@/components/documents/DeleteDocumentDialog';
import { DocumentList } from '@/components/documents/DocumentList';
import { UploadZone } from '@/components/documents/UploadZone';
import { AppHeader } from '@/components/layout/AppHeader';
import { useAuth } from '@/lib/auth';
import { AddLinkDialog } from '@/components/map/AddLinkDialog';
import { AddNodeDialog } from '@/components/map/AddNodeDialog';
import { DeleteNodeDialog } from '@/components/map/DeleteNodeDialog';
import { EditToolbar } from '@/components/map/EditToolbar';
import { ExportDialog } from '@/components/map/ExportDialog';
import { MapCanvas } from '@/components/map/MapCanvas';
import { NodePanel } from '@/components/map/NodePanel';
import { NodePanelEdit } from '@/components/map/NodePanelEdit';
import { ResetLayoutDialog } from '@/components/map/ResetLayoutDialog';
import type { LayoutInput } from '@/components/map/layout';
import { getAncestorChain, getChildNodes, getRelatedNodes } from '@/components/map/node-details';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { FlashcardDialog } from '@/components/flashcards/FlashcardDialog';
import { MergePreviewDialog } from '@/components/merge/MergePreviewDialog';
import { SplitSessionDialog } from '@/components/merge/SplitSessionDialog';
import { QuizHistoryDialog } from '@/components/quiz/QuizHistoryDialog';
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
  ApiError,
  createManualLink,
  createManualNode,
  deleteManualLink,
  deleteNode,
  getAttemptResult,
  getSession,
  getSessionMap,
  sleepWithAbort,
  listDocuments,
  listPendingMergeDrafts,
  processDocumentStep,
  resetSessionLayout,
  restoreSubtree,
  retryWrongQuestions,
  updateBatchPositions,
  updateNode,
  updateNodePosition,
  uploadDocument,
  type DocumentItem,
  type SessionItem,
} from '@/lib/api';
import {
  generateOpId,
  useMapHistoryStore,
  type HistoryExecutor,
  type MapHistoryEntry,
} from '@/stores/mapHistoryStore';

export function SessionDetailPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { refreshUser } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const highlightAttemptId = searchParams.get('highlightAttempt');
  const autoProcessDocId = searchParams.get('autoProcess');
  const navigate = useNavigate();
  const [session, setSession] = useState<SessionItem | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [mapData, setMapData] = useState<LayoutInput | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [spotlightDocId, setSpotlightDocId] = useState<string | null>(null);
  const [maxUploadBytes, setMaxUploadBytes] = useState(DEFAULT_MAX_UPLOAD_BYTES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [docsSheetOpen, setDocsSheetOpen] = useState(false);
  const [draftDismissed, setDraftDismissed] = useState<boolean>(() => {
    if (!sessionId || typeof window === 'undefined') {
      return false;
    }
    try {
      return window.localStorage.getItem(`nodus:draft-dismissed:${sessionId}`) === '1';
    } catch {
      return false;
    }
  });
  const [splitTarget, setSplitTarget] = useState<{
    documentId: string;
    fileName: string;
    suggestedTitle: string;
  } | null>(null);
  const [quizSetupOpen, setQuizSetupOpen] = useState(false);
  const [quizHistoryOpen, setQuizHistoryOpen] = useState(false);
  const [flashcardsOpen, setFlashcardsOpen] = useState(false);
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
  const [exportOpen, setExportOpen] = useState(false);
  const [exportToast, setExportToast] = useState<string | null>(null);

  const historyPast = useMapHistoryStore((s) => s.past);
  const historyFuture = useMapHistoryStore((s) => s.future);
  const isHistorySyncing = useMapHistoryStore((s) => s.isSyncing);
  const historySyncError = useMapHistoryStore((s) => s.syncError);
  const historyPendingRetry = useMapHistoryStore((s) => s.pendingRetry);
  const historyNotice = useMapHistoryStore((s) => s.notice);
  const setHistorySession = useMapHistoryStore((s) => s.setSession);
  const pushHistory = useMapHistoryStore((s) => s.push);
  const clearHistory = useMapHistoryStore((s) => s.clear);
  const clearHistoryNotice = useMapHistoryStore((s) => s.clearNotice);
  const runUndo = useMapHistoryStore((s) => s.undo);
  const runRedo = useMapHistoryStore((s) => s.redo);

  useEffect(() => {
    setHistorySession(sessionId ?? null);
    if (!sessionId || typeof window === 'undefined') {
      setDraftDismissed(false);
      return;
    }
    try {
      setDraftDismissed(window.localStorage.getItem(`nodus:draft-dismissed:${sessionId}`) === '1');
    } catch {
      setDraftDismissed(false);
    }
  }, [sessionId, setHistorySession]);

  const loadData = useCallback(async () => {
    if (!sessionId) {
      return;
    }
    const requestSessionId = sessionId;
    setLoading(true);
    setError(null);
    setSelectedNodeId(null);
    setMapData(null);
    setDocuments([]);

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

  const [activeDocIds, setActiveDocIds] = useState<Set<string>>(() => new Set());
  const activeDocLoopsRef = useRef<Set<string>>(new Set());
  const activeDocAbortRef = useRef<Map<string, AbortController>>(new Map());

  useEffect(() => {
    const aborts = activeDocAbortRef.current;
    const loops = activeDocLoopsRef.current;
    return () => {
      for (const ctrl of aborts.values()) {
        ctrl.abort();
      }
      aborts.clear();
      loops.clear();
    };
  }, [sessionId]);

  const runDocumentProcessLoop = useCallback(
    async (docId: string, startChunk?: number) => {
      if (!sessionId || activeDocLoopsRef.current.has(docId)) {
        return;
      }
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }

      const controller = new AbortController();
      activeDocLoopsRef.current.add(docId);
      activeDocAbortRef.current.set(docId, controller);
      setActiveDocIds(new Set(activeDocLoopsRef.current));

      try {
        const existingDoc = documents.find((d) => d.id === docId);
        let expected = startChunk ?? existingDoc?.completed_chunks ?? 0;

        while (!controller.signal.aborted && activeSessionRef.current === sessionId) {
          if (typeof navigator !== 'undefined' && navigator.onLine === false) {
            break;
          }
          try {
            const stepRes = await processDocumentStep(
              sessionId,
              docId,
              expected,
              controller.signal,
            );
            if (controller.signal.aborted || activeSessionRef.current !== sessionId) {
              break;
            }
            setDocuments((prev) => prev.map((d) => (d.id === docId ? stepRes.document : d)));
            if (stepRes.done) {
              if (stepRes.mode === 'extract' || (stepRes.operations_count ?? 0) > 0) {
                try {
                  window.localStorage.removeItem(`nodus:draft-dismissed:${sessionId}`);
                } catch {
                  // abaikan jika storage tidak tersedia
                }
                setDraftDismissed(false);
              }
              await loadData();
              if (stepRes.mode === 'merge' && (stepRes.operations_count ?? 0) === 0) {
                setSplitTarget({
                  documentId: docId,
                  fileName: stepRes.document.file_name,
                  suggestedTitle: stepRes.suggested_session_title ?? 'Sesi Belajar Baru',
                });
              }
              break;
            }
            expected = stepRes.completed_chunks;
          } catch (stepErr) {
            if (stepErr instanceof ApiError && stepErr.status === 429) {
              const waitSec = stepErr.retryAfterSeconds ?? 2;
              await sleepWithAbort(waitSec * 1000, controller.signal);
              continue;
            }
            throw stepErr;
          }
        }
      } catch {
        if (!controller.signal.aborted && activeSessionRef.current === sessionId) {
          const refreshed = await listDocuments(sessionId).catch(() => null);
          if (refreshed && activeSessionRef.current === sessionId) {
            setDocuments(refreshed.documents);
          }
        }
      } finally {
        activeDocLoopsRef.current.delete(docId);
        activeDocAbortRef.current.delete(docId);
        setActiveDocIds(new Set(activeDocLoopsRef.current));
      }
    },
    [sessionId, documents, loadData],
  );

  useEffect(() => {
    if (loading || !sessionId || !autoProcessDocId) {
      return;
    }
    const targetDoc = documents.find(
      (d) => d.id === autoProcessDocId && d.session_id === sessionId,
    );
    if (!targetDoc) {
      return;
    }
    const next = new URLSearchParams(searchParams);
    next.delete('autoProcess');
    setSearchParams(next, { replace: true });
    if (targetDoc.status === 'uploaded' || targetDoc.status === 'failed') {
      void runDocumentProcessLoop(targetDoc.id, targetDoc.completed_chunks ?? 0);
    }
  }, [
    loading,
    sessionId,
    autoProcessDocId,
    documents,
    searchParams,
    setSearchParams,
    runDocumentProcessLoop,
  ]);

  const handleUpload = async (file: File, onProgress?: (percent: number) => void) => {
    if (!sessionId) {
      return;
    }
    const created = await uploadDocument(sessionId, file, onProgress);
    setDocuments((prev) => [...prev, created]);
    setUploadOpen(false);
    void runDocumentProcessLoop(created.id, created.completed_chunks ?? 0);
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
    clearHistory('Riwayat undo/redo dikosongkan karena dokumen dihapus dari peta.');
    void reloadMapOnly();
  };

  const handleSaveNodeEdit = async (nodeId: string, payload: UpdateNodeRequest) => {
    const beforeNode = mapData?.nodes.find((n) => n.id === nodeId);
    const updated = await updateNode(nodeId, payload);
    if (sessionId && beforeNode) {
      pushHistory({
        type: 'update_node',
        sessionId,
        nodeId,
        before: {
          label: beforeNode.label,
          detail: beforeNode.detail ?? '',
          edited_by_user: Boolean(beforeNode.edited_by_user),
        },
        after: {
          label: updated.label,
          detail: updated.detail,
          edited_by_user: updated.edited_by_user,
        },
      });
    }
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
    pushHistory({
      type: 'create_node',
      sessionId,
      node: {
        id: created.id,
        parent_id: created.parent_id ?? parentId,
        label: created.label,
        detail: created.detail,
        source_doc_id: created.source_doc_id,
        source_page: created.source_page,
        edited_by_user: created.edited_by_user,
        pos_x: created.pos_x,
        pos_y: created.pos_y,
      },
      undoOpId: generateOpId(),
      redoOpId: generateOpId(),
    });
    setAddNodeMode(null);
    setSelectedNodeId(created.id);
    await reloadMapOnly();
  };

  const handleNodeDeleted = (result: DeleteNodeResponse) => {
    const deletedRootId = deleteNodeId;
    setDeleteNodeId(null);
    if (sessionId && deletedRootId && result.deletion_id) {
      pushHistory({
        type: 'delete_subtree',
        sessionId,
        rootNodeId: deletedRootId,
        deletionId: result.deletion_id,
        undoOpId: generateOpId(),
        redoOpId: generateOpId(),
      });
    }
    if (selectedNodeId && result.deleted_node_ids.includes(selectedNodeId)) {
      setSelectedNodeId(null);
    }
    void reloadMapOnly();
  };

  const handleNodeDragStop = useCallback(
    async (nodeId: string, pos: { x: number; y: number }) => {
      const beforeNode = mapData?.nodes.find((n) => n.id === nodeId);
      const beforePos = {
        pos_x: beforeNode?.pos_x ?? 0,
        pos_y: beforeNode?.pos_y ?? 0,
      };
      try {
        const updated = await updateNodePosition(nodeId, { pos_x: pos.x, pos_y: pos.y });
        if (sessionId && (beforePos.pos_x !== updated.pos_x || beforePos.pos_y !== updated.pos_y)) {
          pushHistory({
            type: 'move_node',
            sessionId,
            nodeId,
            before: beforePos,
            after: { pos_x: updated.pos_x, pos_y: updated.pos_y },
          });
        }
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
    [mapData, sessionId, pushHistory, reloadMapOnly],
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
    pushHistory({
      type: 'create_link',
      sessionId,
      link: {
        id: created.id,
        from_node: created.from_node,
        to_node: created.to_node,
        label: created.label,
      },
      undoOpId: generateOpId(),
      redoOpId: generateOpId(),
    });
    setLinkDraft(null);
    setMapData((prev) => (prev ? { ...prev, links: [...(prev.links ?? []), created] } : prev));
  };

  const handleDeleteLink = useCallback(
    async (linkId: string) => {
      const existing = (mapData?.links ?? []).find((l) => l.id === linkId);
      await deleteManualLink(linkId);
      if (sessionId && existing) {
        pushHistory({
          type: 'delete_link',
          sessionId,
          link: {
            id: existing.id,
            from_node: existing.from_node,
            to_node: existing.to_node,
            label: existing.label,
          },
          undoOpId: generateOpId(),
          redoOpId: generateOpId(),
        });
      }
      setMapData((prev) =>
        prev ? { ...prev, links: (prev.links ?? []).filter((l) => l.id !== linkId) } : prev,
      );
    },
    [mapData, sessionId, pushHistory],
  );

  const handleResetLayoutConfirm = async () => {
    if (!sessionId) {
      return;
    }
    const beforePositions = (mapData?.nodes ?? [])
      .filter((n) => (n.pos_x ?? 0) !== 0 || (n.pos_y ?? 0) !== 0)
      .map((n) => ({ id: n.id, pos_x: n.pos_x ?? 0, pos_y: n.pos_y ?? 0 }));
    await resetSessionLayout(sessionId);
    if (beforePositions.length > 0) {
      pushHistory({
        type: 'reset_layout',
        sessionId,
        beforePositions,
      });
    }
    setResetLayoutOpen(false);
    await reloadMapOnly();
  };

  const historyExecutor = useMemo<HistoryExecutor>(
    () => ({
      onReloadMap: reloadMapOnly,
      applyUndo: async (entry: MapHistoryEntry) => {
        switch (entry.type) {
          case 'create_node':
            await deleteNode(entry.node.id, entry.undoOpId);
            if (selectedNodeId === entry.node.id) {
              setSelectedNodeId(null);
            }
            break;
          case 'update_node':
            await updateNode(entry.nodeId, entry.before);
            break;
          case 'delete_subtree':
            await restoreSubtree(entry.sessionId, {
              deletion_id: entry.deletionId,
              op_id: entry.undoOpId,
            });
            break;
          case 'move_node':
            await updateNodePosition(entry.nodeId, entry.before);
            break;
          case 'reset_layout':
            await updateBatchPositions(entry.sessionId, { positions: entry.beforePositions });
            break;
          case 'create_link':
            await deleteManualLink(entry.link.id, entry.undoOpId);
            break;
          case 'delete_link':
            await createManualLink(entry.sessionId, {
              id: entry.link.id,
              op_id: entry.undoOpId,
              from_node: entry.link.from_node,
              to_node: entry.link.to_node,
              label: entry.link.label,
            });
            break;
        }
        await reloadMapOnly();
      },
      applyRedo: async (entry: MapHistoryEntry) => {
        switch (entry.type) {
          case 'create_node':
            await createManualNode(entry.sessionId, {
              id: entry.node.id,
              op_id: entry.redoOpId,
              parent_id: entry.node.parent_id,
              label: entry.node.label,
              detail: entry.node.detail,
              source_doc_id: entry.node.source_doc_id,
              source_page: entry.node.source_page,
              edited_by_user: entry.node.edited_by_user,
              pos_x: entry.node.pos_x,
              pos_y: entry.node.pos_y,
            });
            await reloadMapOnly();
            return;
          case 'update_node':
            await updateNode(entry.nodeId, entry.after);
            await reloadMapOnly();
            return;
          case 'delete_subtree': {
            const res = await deleteNode(entry.rootNodeId, entry.redoOpId);
            if (selectedNodeId && res.deleted_node_ids.includes(selectedNodeId)) {
              setSelectedNodeId(null);
            }
            await reloadMapOnly();
            return {
              ...entry,
              deletionId: res.deletion_id ?? entry.deletionId,
              undoOpId: generateOpId(),
              redoOpId: generateOpId(),
            };
          }
          case 'move_node':
            await updateNodePosition(entry.nodeId, entry.after);
            await reloadMapOnly();
            return;
          case 'reset_layout':
            await resetSessionLayout(entry.sessionId);
            await reloadMapOnly();
            return;
          case 'create_link':
            await createManualLink(entry.sessionId, {
              id: entry.link.id,
              op_id: entry.redoOpId,
              from_node: entry.link.from_node,
              to_node: entry.link.to_node,
              label: entry.link.label,
            });
            await reloadMapOnly();
            return;
          case 'delete_link':
            await deleteManualLink(entry.link.id, entry.redoOpId);
            await reloadMapOnly();
            return;
        }
      },
    }),
    [reloadMapOnly, selectedNodeId],
  );

  const handleUndo = useCallback(() => {
    void runUndo(historyExecutor);
  }, [runUndo, historyExecutor]);

  const handleRedo = useCallback(() => {
    void runRedo(historyExecutor);
  }, [runRedo, historyExecutor]);

  useEffect(() => {
    if (!editMode) {
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((key === 'z' && e.shiftKey) || key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editMode, handleUndo, handleRedo]);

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
      if (sessionId) {
        try {
          window.localStorage.removeItem(`nodus:draft-dismissed:${sessionId}`);
        } catch {
          // abaikan jika storage tidak tersedia
        }
        setDraftDismissed(false);
      }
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
      clearHistory('Riwayat undo/redo dikosongkan karena draf penggabungan diterapkan.');
    },
    [sessionId, reloadMapOnly, clearHistory],
  );

  const handleMergeRejected = useCallback((draftId: string) => {
    setMergeDialogOpen(false);
    setPendingDrafts((prev) => prev.filter((d) => d.id !== draftId));
  }, []);

  const hasMap = Boolean(mapData && mapData.nodes.length > 0);
  const activeDraft = pendingDrafts[0] ?? null;

  return (
    <div className="bg-background text-foreground flex h-dvh flex-col overflow-hidden">
      <AppHeader fullWidth />

      <div className="bg-surface border-border flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-4 py-2.5 sm:px-6">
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

        <div className="flex flex-wrap items-center gap-2">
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
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setFlashcardsOpen(true)}
              >
                <Layers className="size-4" aria-hidden="true" />
                <span>Flashcard</span>
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setExportOpen(true)}
              >
                <Download className="size-4" aria-hidden="true" />
                <span>Ekspor</span>
              </Button>
            </>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setQuizHistoryOpen(true)}
          >
            <History className="size-4" aria-hidden="true" />
            <span>Riwayat kuis</span>
          </Button>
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

      {historySyncError ? (
        <div
          role="alert"
          className="flex shrink-0 items-center justify-between gap-3 border-b border-danger-border bg-danger-bg px-4 py-2 text-xs text-danger-fg"
        >
          <span>{historySyncError}</span>
          {historyPendingRetry ? (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={isHistorySyncing}
              onClick={historyPendingRetry === 'undo' ? handleUndo : handleRedo}
            >
              Coba lagi
            </Button>
          ) : null}
        </div>
      ) : null}

      {historyNotice ? (
        <div
          role="status"
          className="border-border bg-subtle text-muted-foreground flex shrink-0 items-center justify-between gap-3 border-b px-4 py-1.5 text-xs"
        >
          <span>{historyNotice}</span>
          <button type="button" onClick={clearHistoryNotice} className="underline">
            Tutup
          </button>
        </div>
      ) : null}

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
            <DocumentList
              documents={documents}
              onDelete={handleDelete}
              onResume={(docId) => void runDocumentProcessLoop(docId)}
              activeDocIds={activeDocIds}
              selectedDocId={spotlightDocId}
              onSelectDoc={(docId) => {
                setSpotlightDocId((prev) => (prev === docId ? null : docId));
                void refreshUser();
              }}
              compact
            />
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
                spotlightDocId={spotlightDocId}
                spotlightDocName={documents.find((d) => d.id === spotlightDocId)?.file_name ?? null}
                onClearSpotlight={() => setSpotlightDocId(null)}
                highlightedWrongNodeIds={highlightedWrongNodeIds}
                onClearHighlight={handleClearHighlight}
                onRetryWrong={() => void handleRetryWrongFromMap()}
                retryWrongLoading={retryingWrong}
                newNodeIds={newNodeIds}
                onClearNewBadges={handleClearNewBadges}
                editMode={editMode}
                canUndo={historyPast.length > 0}
                canRedo={historyFuture.length > 0}
                isHistorySyncing={isHistorySyncing}
                onUndo={handleUndo}
                onRedo={handleRedo}
                editToolbar={
                  editMode ? (
                    <EditToolbar
                      selectedNode={selectedNode}
                      totalNodesCount={mapData.nodes.length}
                      canUndo={historyPast.length > 0}
                      canRedo={historyFuture.length > 0}
                      isHistorySyncing={isHistorySyncing}
                      onUndo={handleUndo}
                      onRedo={handleRedo}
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
                  ) : null
                }
                onNodeDragStop={(nodeId, pos) => void handleNodeDragStop(nodeId, pos)}
                onConnectNodes={(fromId, toId) => setLinkDraft({ fromId, toId })}
                onDeleteLink={(linkId) => void handleDeleteLink(linkId)}
              />
              {!draftDismissed ? (
                <div className="pointer-events-none absolute inset-x-3 bottom-14 z-10 flex justify-center md:right-auto md:bottom-3 md:left-3">
                  <div className="pointer-events-auto w-full max-w-[460px]">
                    <DraftBanner
                      onDismiss={() => {
                        if (sessionId) {
                          try {
                            window.localStorage.setItem(`nodus:draft-dismissed:${sessionId}`, '1');
                          } catch {
                            // abaikan jika storage tidak tersedia
                          }
                        }
                        setDraftDismissed(true);
                      }}
                    />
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
          <DocumentList
            documents={documents}
            onDelete={handleDelete}
            onResume={(docId) => void runDocumentProcessLoop(docId)}
            activeDocIds={activeDocIds}
            selectedDocId={spotlightDocId}
            onSelectDoc={(docId) => {
              setSpotlightDocId((prev) => (prev === docId ? null : docId));
              setDocsSheetOpen(false);
              void refreshUser();
            }}
            compact
          />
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

      {sessionId ? (
        <QuizHistoryDialog
          open={quizHistoryOpen}
          onClose={() => setQuizHistoryOpen(false)}
          sessionId={sessionId}
        />
      ) : null}

      {sessionId && mapData ? (
        <FlashcardDialog
          open={flashcardsOpen}
          onClose={() => setFlashcardsOpen(false)}
          nodes={mapData.nodes}
          selectedNodeId={selectedNodeId}
        />
      ) : null}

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

      <SplitSessionDialog
        open={Boolean(splitTarget)}
        documentId={splitTarget?.documentId ?? null}
        fileName={splitTarget?.fileName ?? ''}
        suggestedTitle={splitTarget?.suggestedTitle ?? ''}
        onClose={() => setSplitTarget(null)}
        onCreated={(newSessionId, movedDocId) => {
          setSplitTarget(null);
          void navigate(`/sessions/${newSessionId}?autoProcess=${encodeURIComponent(movedDocId)}`);
        }}
      />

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

      {mapData ? (
        <ExportDialog
          open={exportOpen}
          sessionTitle={session?.title ?? 'Peta Konsep Nodus'}
          mapData={mapData}
          documents={documents}
          onClose={() => setExportOpen(false)}
          onExported={(fmt) => {
            setExportOpen(false);
            setExportToast(`Ekspor ${fmt} selesai`);
            window.setTimeout(() => setExportToast(null), 4000);
          }}
        />
      ) : null}

      {exportToast ? (
        <div
          role="status"
          aria-live="polite"
          className="border-border bg-surface text-foreground fixed right-5 bottom-5 z-50 flex items-center gap-2 rounded-lg border px-4 py-3 text-sm font-medium shadow-md"
        >
          <CheckCircle2 className="size-4 text-success-fg" aria-hidden="true" />
          <span>{exportToast}</span>
        </div>
      ) : null}
    </div>
  );
}
