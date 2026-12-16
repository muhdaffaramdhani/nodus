import { FolderOpen, Plus, Search, Upload } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { AppHeader } from '@/components/layout/AppHeader';
import { ImportMapDialog } from '@/components/sessions/ImportMapDialog';
import { SessionCard } from '@/components/sessions/SessionCard';
import {
  DeleteSessionDialog,
  NewSessionDialog,
  RenameSessionDialog,
} from '@/components/sessions/SessionDialogs';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  createSession,
  deleteSession,
  listSessions,
  renameSession,
  type SessionItem,
} from '@/lib/api';

export function SessionsPage() {
  const navigate = useNavigate();
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newOpen, setNewOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<SessionItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SessionItem | null>(null);

  const loadSessions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listSessions();
      setSessions(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat daftar sesi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const filteredSessions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) {
      return sessions;
    }
    return sessions.filter((s) => s.title.toLowerCase().includes(q));
  }, [sessions, search]);

  const handleCreate = async (title: string) => {
    const created = await createSession(title);
    setSessions((prev) => [created, ...prev]);
    navigate(`/sessions/${created.id}`);
  };

  const handleRename = async (sessionId: string, title: string) => {
    const updated = await renameSession(sessionId, title);
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, title: updated.title } : s)),
    );
  };

  const handleDelete = async (sessionId: string) => {
    await deleteSession(sessionId);
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
  };

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <AppHeader />

      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-6 px-4 py-8 sm:px-8 lg:px-20 lg:py-10">
        <div className="flex flex-col gap-1">
          <h1 className="font-display text-[32px] leading-[40px] font-bold text-foreground">
            Sesi Belajar
          </h1>
          <p className="text-sm text-muted-foreground">
            Pilih sesi mata kuliah untuk meninjau peta konsep atau memulai latihan kuis.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:w-80">
            <Search
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari sesi belajar..."
              aria-label="Cari sesi belajar"
              className="pl-9"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" onClick={() => setImportOpen(true)} className="shrink-0">
              <Upload className="size-4" aria-hidden="true" />
              Impor JSON
            </Button>
            <Button onClick={() => setNewOpen(true)} className="shrink-0">
              <Plus className="size-4" aria-hidden="true" />
              Sesi Baru
            </Button>
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3" aria-busy="true">
            {Array.from({ length: 3 }).map((_, idx) => (
              <div
                key={idx}
                className="h-[186px] animate-pulse rounded-lg border border-border bg-surface"
              />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-border bg-surface p-10 text-center">
            <p className="text-sm font-medium text-red-600">{error}</p>
            <Button variant="secondary" onClick={() => void loadSessions()}>
              Coba Lagi
            </Button>
          </div>
        ) : filteredSessions.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-border bg-surface p-10 text-center">
            <div className="flex max-w-[440px] flex-col items-center gap-3">
              <div className="flex size-16 items-center justify-center rounded-full bg-primary-soft-bg text-primary-soft-fg">
                <FolderOpen className="size-8" aria-hidden="true" />
              </div>
              <h2 className="font-display text-lg font-semibold text-foreground">
                {search.trim() ? 'Sesi tidak ditemukan' : 'Belum ada sesi belajar'}
              </h2>
              <p className="text-sm text-muted-foreground">
                {search.trim()
                  ? `Tidak ada sesi yang cocok dengan "${search.trim()}".`
                  : 'Buat sesi baru lalu unggah materi kuliah untuk menghasilkan peta konsep pertama Anda.'}
              </p>
              {!search.trim() ? (
                <Button className="mt-2" onClick={() => setNewOpen(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  Buat Sesi Pertama
                </Button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {filteredSessions.map((session) => (
              <SessionCard
                key={session.id}
                session={session}
                onRename={setRenameTarget}
                onDelete={setDeleteTarget}
              />
            ))}
          </div>
        )}
      </main>

      <NewSessionDialog open={newOpen} onClose={() => setNewOpen(false)} onCreate={handleCreate} />
      <ImportMapDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onImported={(res) => {
          setImportOpen(false);
          setSessions((prev) => [res.session, ...prev]);
          navigate(`/sessions/${res.session.id}`);
        }}
      />
      <RenameSessionDialog
        session={renameTarget}
        onClose={() => setRenameTarget(null)}
        onRename={handleRename}
      />
      <DeleteSessionDialog
        session={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDelete}
      />
    </div>
  );
}
