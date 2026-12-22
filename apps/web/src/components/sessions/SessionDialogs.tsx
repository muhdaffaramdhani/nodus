import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import type { SessionItem } from '@/lib/api';

interface TitleDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  submitLabel: string;
  initialValue?: string;
  onSubmit: (value: string) => Promise<void>;
}

function SessionTitleDialog({
  open,
  onClose,
  title,
  submitLabel,
  initialValue = '',
  onSubmit,
}: TitleDialogProps) {
  const [value, setValue] = useState(initialValue);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValue(initialValue);
      setError(null);
    }
  }, [open, initialValue]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = value.trim();
    if (!trimmed) {
      setError('Judul sesi wajib diisi.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit(trimmed);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan sesi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={submitting}>
            Batal
          </Button>
          <Button type="submit" form="session-title-form" disabled={submitting}>
            {submitting ? 'Menyimpan...' : submitLabel}
          </Button>
        </>
      }
    >
      <form id="session-title-form" onSubmit={handleSubmit} className="space-y-2">
        <label
          htmlFor="session-title-input"
          className="block text-sm font-semibold text-foreground"
        >
          Judul Sesi
        </label>
        <Input
          id="session-title-input"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="Contoh: Pengantar Basis Data"
          maxLength={120}
          autoFocus
        />
        <p className="text-xs text-muted-foreground">
          Gunakan nama mata kuliah atau topik agar mudah ditemukan kembali.
        </p>
        {error ? <p className="text-xs font-medium text-danger-fg">{error}</p> : null}
      </form>
    </Dialog>
  );
}

export function NewSessionDialog({
  open,
  onClose,
  onCreate,
}: {
  open: boolean;
  onClose: () => void;
  onCreate: (title: string) => Promise<void>;
}) {
  return (
    <SessionTitleDialog
      open={open}
      onClose={onClose}
      title="Sesi Baru"
      submitLabel="Buat"
      onSubmit={onCreate}
    />
  );
}

export function RenameSessionDialog({
  session,
  onClose,
  onRename,
}: {
  session: SessionItem | null;
  onClose: () => void;
  onRename: (sessionId: string, title: string) => Promise<void>;
}) {
  return (
    <SessionTitleDialog
      open={session !== null}
      onClose={onClose}
      title="Ganti Nama Sesi"
      submitLabel="Simpan"
      initialValue={session?.title ?? ''}
      onSubmit={async (title) => {
        if (session) {
          await onRename(session.id, title);
        }
      }}
    />
  );
}

export function DeleteSessionDialog({
  session,
  onClose,
  onConfirm,
}: {
  session: SessionItem | null;
  onClose: () => void;
  onConfirm: (sessionId: string) => Promise<void>;
}) {
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (session) {
      setError(null);
    }
  }, [session]);

  const handleConfirm = async () => {
    if (!session) {
      return;
    }
    setDeleting(true);
    setError(null);
    try {
      await onConfirm(session.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus sesi.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog
      open={session !== null}
      onClose={onClose}
      title="Hapus Sesi?"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={deleting}>
            Batal
          </Button>
          <Button variant="destructive" onClick={handleConfirm} disabled={deleting}>
            {deleting ? 'Menghapus...' : 'Hapus'}
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-sm text-muted-foreground">
        <p>
          Sesi <strong className="text-foreground">{session?.title}</strong> beserta seluruh
          dokumen, peta konsep, dan riwayat kuis di dalamnya akan dihapus permanen.
        </p>
        {error ? <p className="text-xs font-medium text-danger-fg">{error}</p> : null}
      </div>
    </Dialog>
  );
}
