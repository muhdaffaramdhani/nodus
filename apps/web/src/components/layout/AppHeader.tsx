import { LogOut, Moon, Sun } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';

function getInitialDarkMode(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  const saved = window.localStorage.getItem('nodus-theme');
  if (saved === 'dark') {
    return true;
  }
  if (saved === 'light') {
    return false;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
}

export function AppHeader() {
  const [dark, setDark] = useState<boolean>(getInitialDarkMode);
  const { mode, user, signOut } = useAuth();

  useEffect(() => {
    const root = document.documentElement;
    if (dark) {
      root.classList.add('dark');
      window.localStorage.setItem('nodus-theme', 'dark');
    } else {
      root.classList.remove('dark');
      window.localStorage.setItem('nodus-theme', 'light');
    }
  }, [dark]);

  return (
    <header className="flex h-16 w-full shrink-0 items-center justify-between border-b border-border bg-surface px-4 sm:px-8 lg:px-20">
      <Link to="/sessions" className="flex items-center gap-2">
        <span className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-sm">
          <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden="true">
            <circle cx="7" cy="12" r="3" fill="currentColor" />
            <circle cx="17" cy="7" r="2.5" fill="currentColor" opacity="0.9" />
            <circle cx="17" cy="17" r="2.5" fill="currentColor" opacity="0.9" />
            <path
              d="M9.7 10.8L14.7 8.1M9.7 13.2L14.7 15.9"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
          </svg>
        </span>
        <span className="font-display text-xl font-bold text-foreground">Nodus</span>
      </Link>

      <div className="flex items-center gap-3">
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
          className="size-10"
          aria-label={dark ? 'Aktifkan mode terang' : 'Aktifkan mode gelap'}
          onClick={() => setDark((prev) => !prev)}
        >
          {dark ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </Button>

        {mode === 'hosted' && user ? (
          <div className="flex items-center gap-2">
            <div
              className="flex h-10 items-center gap-2 rounded-full border border-border bg-subtle py-1 pr-3 pl-1"
              title={user.email ?? 'Pengguna'}
            >
              <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
                {(user.email?.[0] ?? 'U').toUpperCase()}
              </span>
              <span className="hidden max-w-[160px] truncate text-xs font-medium text-foreground sm:inline">
                {user.email ?? 'Akun'}
              </span>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-10"
              onClick={() => void signOut()}
            >
              <LogOut className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">Keluar</span>
            </Button>
          </div>
        ) : (
          <div
            className="flex h-10 items-center gap-2 rounded-full border border-border bg-subtle py-1 pr-3 pl-1"
            title="Mode Lokal"
          >
            <span className="flex size-8 items-center justify-center rounded-full bg-primary text-xs font-medium text-primary-foreground">
              L
            </span>
            <span className="hidden text-xs font-medium text-foreground sm:inline">Lokal</span>
          </div>
        )}
      </div>
    </header>
  );
}
