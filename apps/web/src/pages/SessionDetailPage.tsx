import { DEFAULT_MAX_UPLOAD_BYTES } from '@nodus/shared';
import { ArrowLeft, FileText, Plus, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { DocumentList } from '@/components/documents/DocumentList';
import { UploadZone } from '@/components/documents/UploadZone';
import { AppHeader } from '@/components/layout/AppHeader';
import { MapCanvas } from '@/components/map/MapCanvas';
import { NodePanel } from '@/components/map/NodePanel';
import type { LayoutInput } from '@/components/map/layout';
import { getAncestorChain, getChildNodes, getRelatedNodes } from '@/components/map/node-details';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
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
  deleteDocument,
  getAttemptResult,
  getSession,
  getSessionMap,
  listDocuments,
  retryWrongQuestions,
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

  const activeSessionRef = useRef(sessionId);
  activeSessionRef.current = sessionId;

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
      const [sess, docsRes, mapRes] = await Promise.all([
        getSession(requestSessionId),
        listDocuments(requestSessionId),
        getSessionMap(requestSessionId),
      ]);
      if (activeSessionRef.current !== requestSessionId) {
        return;
      }
      setSession(sess);
      setDocuments(docsRes.documents);
      setMaxUploadBytes(docsRes.limits.max_upload_bytes);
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
      const mapRes = await getSessionMap(requestSessionId);
      if (activeSessionRef.current !== requestSessionId) {
        return;
      }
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
    await deleteDocument(documentId);
    setDocuments((prev) => prev.filter((d) => d.id !== documentId));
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

  const hasMap = Boolean(mapData && mapData.nodes.length > 0);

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
          {hasMap ? (
            <Button type="button" size="sm" onClick={() => openQuizSetup(null)}>
              <Sparkles className="size-4" aria-hidden="true" />
              <span>Latih sekarang</span>
            </Button>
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
              />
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
            <NodePanel
              node={selectedNode}
              ancestors={ancestors}
              childrenNodes={childrenNodes}
              relatedNodes={relatedNodes}
              sourceDocument={sourceDocument}
              onSelectNode={(id) => setSelectedNodeId(id)}
              onClose={() => setSelectedNodeId(null)}
              onPracticeNode={(id) => openQuizSetup(id)}
            />
          </div>
        ) : null}
      </div>

      {/* Bottom sheet mobile untuk detail simpul */}
      <MobileBottomSheet open={Boolean(selectedNode)} onClose={() => setSelectedNodeId(null)}>
        {selectedNode ? (
          <NodePanel
            node={selectedNode}
            ancestors={ancestors}
            childrenNodes={childrenNodes}
            relatedNodes={relatedNodes}
            sourceDocument={sourceDocument}
            onSelectNode={(id) => setSelectedNodeId(id)}
            onClose={() => setSelectedNodeId(null)}
            onPracticeNode={(id) => openQuizSetup(id)}
          />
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
    </div>
  );
}
