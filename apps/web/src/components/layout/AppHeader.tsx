import { ChevronDown, LogOut, Moon, Sun, User } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/lib/auth';
import { applyThemePreference, getInitialDarkTheme } from '@/lib/theme';

function getProfileStorageKey(userId: string | undefined): string {
  return `nodus-profile-name:${userId ?? 'local'}`;
}

function getDefaultDisplayName(mode: 'local' | 'hosted', email: string | null | undefined): string {
  if (mode === 'local') {
    return 'Pengguna Lokal';
  }
  const localPart = email?.split('@')[0]?.trim();
  if (!localPart) {
    return 'Pengguna';
  }
  return (
    localPart
      .replace(/[._-]+/g, ' ')
      .replace(/\d+$/g, '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => (w[0] ? w[0].toUpperCase() + w.slice(1) : ''))
      .join(' ') || localPart
  );
}

function getAvatarInitials(displayName: string, fallback: string): string {
  const words = displayName
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0);
  if (words.length >= 2) {
    return `${words[0]?.[0] ?? ''}${words[1]?.[0] ?? ''}`.toUpperCase();
  }
  if (words.length === 1 && words[0]) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return fallback.slice(0, 2).toUpperCase();
}

export interface AppHeaderProps {
  fullWidth?: boolean;
}

export function AppHeader({ fullWidth = false }: AppHeaderProps) {
  const { mode, user, signOut } = useAuth();
  const [dark, setDark] = useState<boolean>(() => getInitialDarkTheme());

  const storageKey = getProfileStorageKey(user?.user_id);
  const [nickname, setNickname] = useState<string>(() => {
    if (typeof window === 'undefined') {
      return '';
    }
    return window.localStorage.getItem(storageKey) ?? '';
  });
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [draftName, setDraftName] = useState('');
  const menuContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    setNickname(window.localStorage.getItem(storageKey) ?? '');
  }, [storageKey]);

  useEffect(() => {
    applyThemePreference(dark);
  }, [dark]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onPointerDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const effectiveName = nickname.trim() || getDefaultDisplayName(mode, user?.email);
  const initials = getAvatarInitials(effectiveName, mode === 'local' ? 'L' : (user?.email ?? 'U'));
  const subText =
    mode === 'hosted' && user ? (user.email ?? 'Akun terdaftar') : 'Mode Lokal (tanpa login)';

  const openProfileDialog = () => {
    setMenuOpen(false);
    setDraftName(nickname.trim() || effectiveName);
    setProfileOpen(true);
  };

  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = draftName.trim().slice(0, 40);
    if (cleaned) {
      window.localStorage.setItem(storageKey, cleaned);
      setNickname(cleaned);
    } else {
      window.localStorage.removeItem(storageKey);
      setNickname('');
    }
    setProfileOpen(false);
  };

  return (
    <>
      <header className="w-full shrink-0 border-b border-border bg-surface">
        <div
          className={
            fullWidth
              ? 'flex h-16 w-full items-center justify-between px-4 sm:px-6'
              : 'nodus-container flex h-16 items-center justify-between'
          }
        >
          <Link to="/sessions" className="flex items-center gap-2">
            <img
              src="/favicon.png"
              alt=""
              className="size-9 rounded-lg object-cover shadow-sm"
              aria-hidden="true"
            />
            <span className="font-display text-xl font-bold text-foreground">Nodus</span>
          </Link>

          <div className="flex items-center gap-2.5">
            {mode === 'hosted' &&
            user?.quota &&
            !user.quota.unlimited &&
            user.quota.upload &&
            user.quota.quiz ? (
              <div
                className="hidden items-center gap-2 rounded-lg border border-border bg-subtle px-2.5 py-1.5 text-xs text-muted-foreground md:inline-flex"
                title={`Sisa kuota harian (${user.quota.timeZone})`}
              >
                <span className="font-medium text-foreground">
                  Unggah {user.quota.upload.remaining}/{user.quota.upload.limit}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-foreground">
                  Kuis {user.quota.quiz.remaining}/{user.quota.quiz.limit}
                </span>
              </div>
            ) : null}

            {user?.role === 'admin' ? (
              <Link
                to="/admin"
                className="inline-flex h-10 items-center rounded-lg border border-border bg-surface px-3 text-xs font-semibold text-foreground hover:bg-subtle"
              >
                Admin
              </Link>
            ) : null}

            <Button
              variant="secondary"
              size="icon"
              className="size-10 transition-colors duration-150"
              aria-label={dark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              title={dark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
              onClick={() => setDark((prev) => !prev)}
            >
              {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
            </Button>

            <div ref={menuContainerRef} className="relative">
              <button
                type="button"
                aria-label="Menu profil"
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen((prev) => !prev)}
                className="flex h-10 items-center gap-1.5 rounded-full border border-border bg-subtle py-1 pr-2.5 pl-1 transition-colors hover:bg-surface focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              >
                <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {initials}
                </span>
                <ChevronDown
                  className={`size-4 text-muted-foreground transition-transform ${menuOpen ? 'rotate-180' : ''}`}
                  aria-hidden="true"
                />
              </button>

              {menuOpen ? (
                <div
                  role="menu"
                  aria-label="Opsi akun"
                  className="absolute right-0 z-40 mt-2 w-64 rounded-xl border border-border bg-surface p-1.5 shadow-lg"
                >
                  <div className="px-3 py-2.5">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {effectiveName}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">{subText}</p>
                  </div>

                  {mode === 'hosted' &&
                  user?.quota &&
                  !user.quota.unlimited &&
                  user.quota.upload &&
                  user.quota.quiz ? (
                    <>
                      <div className="my-1 border-t border-border" />
                      <div className="px-3 py-2 text-xs">
                        <p className="mb-1 font-semibold text-muted-foreground">
                          Sisa kuota harian
                        </p>
                        <div className="flex items-center justify-between py-0.5 text-foreground">
                          <span>Unggah dokumen</span>
                          <span className="tabular-nums font-semibold">
                            {user.quota.upload.remaining}/{user.quota.upload.limit}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-0.5 text-foreground">
                          <span>Pembuatan kuis</span>
                          <span className="tabular-nums font-semibold">
                            {user.quota.quiz.remaining}/{user.quota.quiz.limit}
                          </span>
                        </div>
                      </div>
                    </>
                  ) : null}

                  <div className="my-1 border-t border-border" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={openProfileDialog}
                    className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-foreground hover:bg-subtle"
                  >
                    <User className="size-4 text-muted-foreground" aria-hidden="true" />
                    <span>Profil</span>
                  </button>

                  {mode === 'hosted' && user ? (
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        void signOut();
                      }}
                      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium text-destructive hover:bg-subtle"
                    >
                      <LogOut className="size-4" aria-hidden="true" />
                      <span>Keluar</span>
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      </header>

      <Dialog open={profileOpen} onClose={() => setProfileOpen(false)} title="Profil Akun">
        <form onSubmit={handleSaveProfile} className="flex flex-col gap-5 p-5">
          {/* Kartu pratinjau avatar & info akun */}
          <div className="flex items-center gap-4 rounded-xl border border-border bg-subtle p-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-primary text-lg font-semibold text-primary-foreground shadow-sm">
              {getAvatarInitials(
                draftName.trim() || getDefaultDisplayName(mode, user?.email),
                mode === 'local' ? 'L' : (user?.email ?? 'U'),
              )}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="truncate text-base font-semibold text-foreground">
                  {draftName.trim() || getDefaultDisplayName(mode, user?.email)}
                </p>
                <span className="inline-flex shrink-0 items-center rounded-full bg-primary-soft-bg px-2 py-0.5 text-[11px] font-semibold text-primary-soft-fg">
                  {mode === 'local' ? 'Mode Lokal' : user?.role === 'admin' ? 'Admin' : 'Pengguna'}
                </span>
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">{subText}</p>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="profile-nickname" className="text-sm font-medium text-foreground">
                Nama panggilan
              </label>
              <span className="text-xs text-muted-foreground">{draftName.trim().length}/40</span>
            </div>
            <Input
              id="profile-nickname"
              type="text"
              maxLength={40}
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder="Masukkan nama panggilan Anda"
              autoFocus
            />
            <p className="text-xs text-muted-foreground">
              Digunakan untuk tampilan nama di menu akun dan inisial avatar.
            </p>
          </div>

          {mode === 'hosted' && user?.email ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-foreground">Email terdaftar</span>
              <div className="rounded-lg border border-border bg-subtle px-3 py-2 text-sm text-muted-foreground">
                {user.email}
              </div>
            </div>
          ) : null}

          <div className="flex items-center justify-between border-t border-border pt-4">
            {nickname ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setDraftName('')}
                className="text-muted-foreground"
              >
                Reset default
              </Button>
            ) : (
              <span />
            )}
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => setProfileOpen(false)}>
                Batal
              </Button>
              <Button type="submit">Simpan</Button>
            </div>
          </div>
        </form>
      </Dialog>
    </>
  );
}
