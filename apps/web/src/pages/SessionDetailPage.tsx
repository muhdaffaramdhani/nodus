import { DEFAULT_MAX_UPLOAD_BYTES } from '@nodus/shared';
import { ArrowLeft } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { DocumentList } from '@/components/documents/DocumentList';
import { UploadZone } from '@/components/documents/UploadZone';
import { AppHeader } from '@/components/layout/AppHeader';
import { MapCanvas } from '@/components/map/MapCanvas';
import { NodePanel } from '@/components/map/NodePanel';
import type { LayoutInput } from '@/components/map/layout';
import { getAncestorChain, getChildNodes, getRelatedNodes } from '@/components/map/node-details';
import {
  deleteDocument,
  getSession,
  getSessionMap,
  listDocuments,
  uploadDocument,
  type DocumentItem,
  type SessionItem,
} from '@/lib/api';

export function SessionDetailPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [session, setSession] = useState<SessionItem | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
  const [mapData, setMapData] = useState<LayoutInput | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [maxUploadBytes, setMaxUploadBytes] = useState(DEFAULT_MAX_UPLOAD_BYTES);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!sessionId) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [sess, docsRes, mapRes] = await Promise.all([
        getSession(sessionId),
        listDocuments(sessionId),
        getSessionMap(sessionId),
      ]);
      setSession(sess);
      setDocuments(docsRes.documents);
      setMaxUploadBytes(docsRes.limits.max_upload_bytes);
      if (mapRes.nodes.length > 0) {
        setMapData({
          nodes: mapRes.nodes,
          links: mapRes.links,
        });
      } else {
        setMapData(null);
        setSelectedNodeId(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat sesi.');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleUpload = async (file: File) => {
    if (!sessionId) {
      return;
    }
    const created = await uploadDocument(sessionId, file);
    setDocuments((prev) => [...prev, created]);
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

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <AppHeader />

      <main className="mx-auto flex w-full max-w-[1200px] flex-1 flex-col gap-6 px-4 py-8 sm:px-8">
        <div>
          <Link
            to="/sessions"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Kembali ke Daftar Sesi
          </Link>
        </div>

        {loading ? (
          <div className="h-40 animate-pulse rounded-lg border border-border bg-surface" />
        ) : error ? (
          <div className="rounded-lg border border-border bg-surface p-6 text-sm text-red-600">
            {error}
          </div>
        ) : (
          <>
            <header className="space-y-1">
              <h1 className="font-display text-2xl font-bold text-foreground">
                {session?.title ?? 'Sesi Belajar'}
              </h1>
              <p className="text-sm text-muted-foreground">
                Unggah dokumen materi untuk diproses menjadi peta konsep.
              </p>
            </header>

            <UploadZone maxBytes={maxUploadBytes} onUpload={handleUpload} />

            <section className="space-y-3">
              <h2 className="font-display text-lg font-semibold text-foreground">
                Daftar Dokumen ({documents.length})
              </h2>
              <DocumentList documents={documents} onDelete={handleDelete} />
            </section>

            {mapData && mapData.nodes.length > 0 ? (
              <section className="space-y-3" aria-label="Peta Konsep Sesi">
                <h2 className="font-display text-lg font-semibold text-foreground">
                  Peta Konsep ({mapData.nodes.length} simpul)
                </h2>
                {/* Tinggi kontainer bersifat sementara menjelang layout Workspace penuh di Task 1.9 */}
                <div className="flex h-[640px] flex-col overflow-hidden rounded-lg border border-border bg-surface md:flex-row">
                  <div className="min-h-0 flex-1">
                    <MapCanvas
                      data={mapData}
                      selectedNodeId={selectedNodeId}
                      onSelectNode={setSelectedNodeId}
                    />
                  </div>
                  {selectedNode ? (
                    <NodePanel
                      node={selectedNode}
                      ancestors={ancestors}
                      childrenNodes={childrenNodes}
                      relatedNodes={relatedNodes}
                      sourceDocument={sourceDocument}
                      onSelectNode={(id) => setSelectedNodeId(id)}
                      onClose={() => setSelectedNodeId(null)}
                    />
                  ) : null}
                </div>
              </section>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
