import {
  MAX_DAILY_QUOTA,
  type AdminUsageSummary,
  type AllowlistEntry,
  type AllowlistRole,
  type UpdateAllowlistEntryInput,
} from '@nodus/shared';
import {
  AlertCircle,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  ShieldAlert,
  Users,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  createAdminAllowlistEntry,
  getAdminUsageSummary,
  listAdminAllowlist,
  updateAdminAllowlistEntry,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

function StatusPill({ active }: { active: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium',
        active
          ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
          : 'border-rose-200 bg-rose-50 text-rose-800',
      )}
    >
      {active ? (
        <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
      ) : (
        <XCircle className="size-3.5 shrink-0" aria-hidden="true" />
      )}
      <span>{active ? 'Aktif' : 'Nonaktif'}</span>
    </span>
  );
}

function RolePill({ role }: { role: AllowlistRole }) {
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold',
        role === 'admin'
          ? 'border-primary-soft-border bg-primary-soft-bg text-primary-soft-fg'
          : 'border-border bg-subtle text-foreground',
      )}
    >
      {role === 'admin' ? 'Admin' : 'User'}
    </span>
  );
}

export function AdminPage() {
  const { user } = useAuth();
  const [entries, setEntries] = useState<AllowlistEntry[]>([]);
  const [usage, setUsage] = useState<AdminUsageSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Dialog tambah email
  const [addOpen, setAddOpen] = useState(false);
  const [addEmail, setAddEmail] = useState('');
  const [addRole, setAddRole] = useState<AllowlistRole>('user');
  const [addUploadQuota, setAddUploadQuota] = useState('10');
  const [addQuizQuota, setAddQuizQuota] = useState('20');
  const [addError, setAddError] = useState<string | null>(null);
  const [submittingAdd, setSubmittingAdd] = useState(false);

  // Dialog edit
  const [editTarget, setEditTarget] = useState<AllowlistEntry | null>(null);
  const [editRole, setEditRole] = useState<AllowlistRole>('user');
  const [editUploadQuota, setEditUploadQuota] = useState('10');
  const [editQuizQuota, setEditQuizQuota] = useState('20');
  const [editActive, setEditActive] = useState(true);
  const [editError, setEditError] = useState<string | null>(null);
  const [submittingEdit, setSubmittingEdit] = useState(false);

  // Dialog konfirmasi perubahan sensitif (nonaktifkan email / ubah role)
  const [pendingConfirm, setPendingConfirm] = useState<{
    target: AllowlistEntry;
    patch: UpdateAllowlistEntryInput;
    reasons: string[];
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [allowlistData, usageData] = await Promise.all([
        listAdminAllowlist(),
        getAdminUsageSummary(),
      ]);
      setEntries(allowlistData);
      setUsage(usageData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat data admin.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'admin') {
      void loadData();
    } else {
      setLoading(false);
    }
  }, [user?.role, loadData]);

  if (user?.role !== 'admin') {
    return (
      <div className="min-h-screen bg-background text-foreground">
        <AppHeader />
        <main className="mx-auto flex max-w-2xl flex-col items-center gap-4 px-4 py-16 text-center">
          <ShieldAlert className="size-10 text-rose-600" aria-hidden="true" />
          <h1 className="font-display text-2xl font-semibold">Akses Ditolak</h1>
          <p className="text-sm text-muted-foreground">
            Halaman ini hanya tersedia untuk akun dengan peran admin.
          </p>
          <Link
            to="/sessions"
            className="inline-flex h-10 items-center rounded-lg border border-border bg-surface px-4 text-sm font-medium hover:bg-subtle"
          >
            Kembali ke Daftar Sesi
          </Link>
        </main>
      </div>
    );
  }

  const openEditDialog = (entry: AllowlistEntry) => {
    setEditTarget(entry);
    setEditRole(entry.role);
    setEditUploadQuota(String(entry.daily_upload_quota));
    setEditQuizQuota(String(entry.daily_quiz_quota));
    setEditActive(entry.active);
    setEditError(null);
  };

  const handleAddSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAddError(null);
    const uploadQuota = Number(addUploadQuota);
    const quizQuota = Number(addQuizQuota);
    if (
      !Number.isInteger(uploadQuota) ||
      uploadQuota < 0 ||
      uploadQuota > MAX_DAILY_QUOTA ||
      !Number.isInteger(quizQuota) ||
      quizQuota < 0 ||
      quizQuota > MAX_DAILY_QUOTA
    ) {
      setAddError(`Kuota harus bilangan bulat antara 0 dan ${MAX_DAILY_QUOTA}.`);
      return;
    }

    setSubmittingAdd(true);
    try {
      await createAdminAllowlistEntry({
        email: addEmail.trim().toLowerCase(),
        role: addRole,
        daily_upload_quota: uploadQuota,
        daily_quiz_quota: quizQuota,
      });
      setAddOpen(false);
      setAddEmail('');
      setAddRole('user');
      setAddUploadQuota('10');
      setAddQuizQuota('20');
      await loadData();
    } catch (err) {
      setAddError(err instanceof Error ? err.message : 'Gagal menambahkan email.');
    } finally {
      setSubmittingAdd(false);
    }
  };

  const applyEditPatch = async (target: AllowlistEntry, patch: UpdateAllowlistEntryInput) => {
    setSubmittingEdit(true);
    setEditError(null);
    try {
      await updateAdminAllowlistEntry(target.email, patch);
      setPendingConfirm(null);
      setEditTarget(null);
      await loadData();
    } catch (err) {
      setPendingConfirm(null);
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui pengguna.');
    } finally {
      setSubmittingEdit(false);
    }
  };

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editTarget) {
      return;
    }
    setEditError(null);

    const uploadQuota = Number(editUploadQuota);
    const quizQuota = Number(editQuizQuota);
    if (
      !Number.isInteger(uploadQuota) ||
      uploadQuota < 0 ||
      uploadQuota > MAX_DAILY_QUOTA ||
      !Number.isInteger(quizQuota) ||
      quizQuota < 0 ||
      quizQuota > MAX_DAILY_QUOTA
    ) {
      setEditError(`Kuota harus bilangan bulat antara 0 dan ${MAX_DAILY_QUOTA}.`);
      return;
    }

    const patch: UpdateAllowlistEntryInput = {};
    if (editRole !== editTarget.role) {
      patch.role = editRole;
    }
    if (uploadQuota !== editTarget.daily_upload_quota) {
      patch.daily_upload_quota = uploadQuota;
    }
    if (quizQuota !== editTarget.daily_quiz_quota) {
      patch.daily_quiz_quota = quizQuota;
    }
    if (editActive !== editTarget.active) {
      patch.active = editActive;
    }

    if (Object.keys(patch).length === 0) {
      setEditTarget(null);
      return;
    }

    const reasons: string[] = [];
    if (editTarget.active && editActive === false) {
      reasons.push(`Menonaktifkan akses untuk ${editTarget.email}`);
    }
    if (editRole !== editTarget.role) {
      reasons.push(`Mengubah role ${editTarget.email} dari ${editTarget.role} menjadi ${editRole}`);
    }

    if (reasons.length > 0) {
      setPendingConfirm({ target: editTarget, patch, reasons });
      return;
    }

    await applyEditPatch(editTarget, patch);
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <AppHeader />
      <main className="mx-auto flex max-w-5xl flex-col gap-8 px-4 py-8 sm:px-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="font-display text-2xl font-bold text-foreground">Dashboard Admin</h1>
            <p className="text-sm text-muted-foreground">
              Kelola daftar akses (allowlist), kuota harian, dan ringkasan pemakaian AI.
            </p>
          </div>
          <Button type="button" onClick={() => setAddOpen(true)}>
            <Plus className="size-4" aria-hidden="true" />
            <span>Tambah Email</span>
          </Button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 rounded-xl border border-border bg-surface py-16 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            <span>Memuat data admin...</span>
          </div>
        ) : null}

        {!loading && error ? (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800"
          >
            <div className="flex items-center gap-2 font-medium">
              <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <div>
              <Button type="button" variant="secondary" size="sm" onClick={() => void loadData()}>
                Coba lagi
              </Button>
            </div>
          </div>
        ) : null}

        {!loading && !error ? (
          <>
            <section
              aria-label="Ringkasan pemakaian"
              className="grid grid-cols-1 gap-4 sm:grid-cols-3"
            >
              <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
                <p className="text-xs font-medium text-muted-foreground">Total Panggilan AI</p>
                <p className="mt-1 font-display text-2xl font-bold">{usage?.total_requests ?? 0}</p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
                <p className="text-xs font-medium text-muted-foreground">
                  Pemakaian Hari Ini ({usage?.timezone ?? 'Asia/Jakarta'})
                </p>
                <p className="mt-1 font-display text-2xl font-bold">{usage?.today_requests ?? 0}</p>
              </div>
              <div className="rounded-xl border border-border bg-surface p-5 shadow-sm">
                <p className="text-xs font-medium text-muted-foreground">Total Token</p>
                <p className="mt-1 font-display text-lg font-bold">
                  {(usage?.total_tokens_in ?? 0).toLocaleString('id-ID')} in /{' '}
                  {(usage?.total_tokens_out ?? 0).toLocaleString('id-ID')} out
                </p>
              </div>
            </section>

            {usage && usage.by_action.length > 0 ? (
              <section
                aria-label="Rincian pemakaian per aksi"
                className="flex flex-wrap gap-2 rounded-xl border border-border bg-surface p-4"
              >
                {usage.by_action.map((item) => (
                  <div
                    key={item.action}
                    className="rounded-lg border border-border bg-subtle px-3 py-2 text-xs"
                  >
                    <span className="font-semibold text-foreground">{item.action}:</span>{' '}
                    <span className="text-muted-foreground">
                      {item.count}x ({item.tokens_in.toLocaleString('id-ID')} in /{' '}
                      {item.tokens_out.toLocaleString('id-ID')} out)
                    </span>
                  </div>
                ))}
              </section>
            ) : null}

            <section aria-label="Daftar allowlist" className="flex flex-col gap-3">
              <h2 className="font-display text-lg font-semibold">Daftar Allowlist</h2>

              {entries.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-surface px-4 py-12 text-center">
                  <Users className="size-6 text-muted-foreground" aria-hidden="true" />
                  <p className="text-sm font-medium text-foreground">
                    Belum ada email di allowlist.
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Tambahkan email pengguna agar mereka dapat masuk di mode hosted.
                  </p>
                </div>
              ) : (
                <>
                  {/* Tabel desktop */}
                  <div className="hidden overflow-x-auto rounded-xl border border-border bg-surface md:block">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-border bg-subtle text-xs text-muted-foreground">
                        <tr>
                          <th className="px-4 py-3 font-semibold">Email</th>
                          <th className="px-4 py-3 font-semibold">Role</th>
                          <th className="px-4 py-3 font-semibold">Kuota Unggah</th>
                          <th className="px-4 py-3 font-semibold">Kuota Kuis</th>
                          <th className="px-4 py-3 font-semibold">Status</th>
                          <th className="px-4 py-3 text-right font-semibold">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {entries.map((entry) => (
                          <tr key={entry.email} className="hover:bg-subtle/60">
                            <td className="px-4 py-3 font-medium text-foreground">{entry.email}</td>
                            <td className="px-4 py-3">
                              <RolePill role={entry.role} />
                            </td>
                            <td className="px-4 py-3 text-muted-foreground">
                              {entry.daily_upload_quota}/hari
                            </td>
                            <td className="px-4 py-3 text-muted-foreground">
                              {entry.daily_quiz_quota}/hari
                            </td>
                            <td className="px-4 py-3">
                              <StatusPill active={entry.active} />
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => openEditDialog(entry)}
                              >
                                <Pencil className="size-3.5" aria-hidden="true" />
                                <span>Ubah</span>
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Daftar kartu mobile */}
                  <ul className="flex flex-col gap-3 md:hidden">
                    {entries.map((entry) => (
                      <li
                        key={entry.email}
                        className="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="break-all text-sm font-semibold text-foreground">
                            {entry.email}
                          </span>
                          <StatusPill active={entry.active} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                          <RolePill role={entry.role} />
                          <span>Unggah: {entry.daily_upload_quota}/hari</span>
                          <span>&bull;</span>
                          <span>Kuis: {entry.daily_quiz_quota}/hari</span>
                        </div>
                        <div className="flex justify-end">
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => openEditDialog(entry)}
                          >
                            <Pencil className="size-3.5" aria-hidden="true" />
                            <span>Ubah</span>
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>
          </>
        ) : null}
      </main>

      {/* Dialog tambah email */}
      <Dialog open={addOpen} onClose={() => setAddOpen(false)} title="Tambah Email ke Allowlist">
        <form className="flex flex-col gap-4" onSubmit={(e) => void handleAddSubmit(e)}>
          {addError ? (
            <div
              role="alert"
              className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
            >
              {addError}
            </div>
          ) : null}

          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold">Email Google</span>
            <Input
              type="email"
              required
              placeholder="nama@contoh.com"
              value={addEmail}
              onChange={(e) => setAddEmail(e.target.value)}
            />
          </label>

          <label className="flex flex-col gap-1.5 text-sm">
            <span className="font-semibold">Role</span>
            <select
              value={addRole}
              onChange={(e) => setAddRole(e.target.value as AllowlistRole)}
              className="h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <option value="user">User</option>
              <option value="admin">Admin</option>
            </select>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-semibold">Kuota Unggah / Hari</span>
              <Input
                type="number"
                min={0}
                max={MAX_DAILY_QUOTA}
                step={1}
                required
                value={addUploadQuota}
                onChange={(e) => setAddUploadQuota(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-semibold">Kuota Kuis / Hari</span>
              <Input
                type="number"
                min={0}
                max={MAX_DAILY_QUOTA}
                step={1}
                required
                value={addQuizQuota}
                onChange={(e) => setAddQuizQuota(e.target.value)}
              />
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>
              Batal
            </Button>
            <Button type="submit" disabled={submittingAdd}>
              {submittingAdd ? 'Menyimpan...' : 'Simpan'}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Dialog edit allowlist */}
      <Dialog
        open={editTarget !== null && pendingConfirm === null}
        onClose={() => setEditTarget(null)}
        title="Ubah Akses Pengguna"
      >
        {editTarget ? (
          <form className="flex flex-col gap-4" onSubmit={(e) => void handleEditSubmit(e)}>
            <p className="text-sm font-medium text-foreground">{editTarget.email}</p>

            {editError ? (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800"
              >
                {editError}
              </div>
            ) : null}

            <label className="flex flex-col gap-1.5 text-sm">
              <span className="font-semibold">Role</span>
              <select
                value={editRole}
                onChange={(e) => setEditRole(e.target.value as AllowlistRole)}
                className="h-10 rounded-lg border border-border bg-surface px-3 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
              >
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-semibold">Kuota Unggah / Hari</span>
                <Input
                  type="number"
                  min={0}
                  max={MAX_DAILY_QUOTA}
                  step={1}
                  required
                  value={editUploadQuota}
                  onChange={(e) => setEditUploadQuota(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1.5 text-sm">
                <span className="font-semibold">Kuota Kuis / Hari</span>
                <Input
                  type="number"
                  min={0}
                  max={MAX_DAILY_QUOTA}
                  step={1}
                  required
                  value={editQuizQuota}
                  onChange={(e) => setEditQuizQuota(e.target.value)}
                />
              </label>
            </div>

            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={editActive}
                onChange={(e) => setEditActive(e.target.checked)}
                className="size-4 rounded border-border"
              />
              <span>Akun aktif</span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => setEditTarget(null)}>
                Batal
              </Button>
              <Button type="submit" disabled={submittingEdit}>
                {submittingEdit ? 'Menyimpan...' : 'Simpan Perubahan'}
              </Button>
            </div>
          </form>
        ) : null}
      </Dialog>

      {/* Dialog konfirmasi perubahan sensitif */}
      <Dialog
        open={pendingConfirm !== null}
        onClose={() => setPendingConfirm(null)}
        title="Konfirmasi Perubahan Akses"
      >
        {pendingConfirm ? (
          <div className="flex flex-col gap-4">
            <p className="text-sm text-foreground">Anda akan melakukan perubahan berikut:</p>
            <ul className="list-disc space-y-1 pl-5 text-sm text-muted-foreground">
              {pendingConfirm.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="secondary"
                disabled={submittingEdit}
                onClick={() => setPendingConfirm(null)}
              >
                Batal
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={submittingEdit}
                onClick={() => void applyEditPatch(pendingConfirm.target, pendingConfirm.patch)}
              >
                {submittingEdit ? 'Memproses...' : 'Ya, Terapkan'}
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
