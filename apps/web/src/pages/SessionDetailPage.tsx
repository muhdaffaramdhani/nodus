import { DEFAULT_MAX_UPLOAD_BYTES } from '@nodus/shared';
import { ArrowLeft } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { DocumentList } from '@/components/documents/DocumentList';
import { UploadZone } from '@/components/documents/UploadZone';
import { AppHeader } from '@/components/layout/AppHeader';
import {
  deleteDocument,
  getSession,
  listDocuments,
  uploadDocument,
  type DocumentItem,
  type SessionItem,
} from '@/lib/api';

export function SessionDetailPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const [session, setSession] = useState<SessionItem | null>(null);
  const [documents, setDocuments] = useState<DocumentItem[]>([]);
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
      const [sess, docsRes] = await Promise.all([getSession(sessionId), listDocuments(sessionId)]);
      setSession(sess);
      setDocuments(docsRes.documents);
      setMaxUploadBytes(docsRes.limits.max_upload_bytes);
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

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <AppHeader />

      <main className="mx-auto flex w-full max-w-[960px] flex-1 flex-col gap-6 px-4 py-8 sm:px-8">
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
          </>
        )}
      </main>
    </div>
  );
}
