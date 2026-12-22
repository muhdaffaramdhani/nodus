import { Calendar, FileText, MoreVertical, Network, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import type { SessionItem } from '@/lib/api';

export interface SessionCardProps {
  session: SessionItem;
  onRename: (session: SessionItem) => void;
  onDelete: (session: SessionItem) => void;
}

export function formatSessionDateId(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }
  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatRelativeTimeId(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  const diffSeconds = Math.round((date.getTime() - now.getTime()) / 1000);
  const absSeconds = Math.abs(diffSeconds);
  const rtf = new Intl.RelativeTimeFormat('id-ID', { numeric: 'auto' });

  if (absSeconds < 60) {
    return 'Baru saja';
  }
  const diffMinutes = Math.round(diffSeconds / 60);
  if (Math.abs(diffMinutes) < 60) {
    return rtf.format(diffMinutes, 'minute');
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (Math.abs(diffHours) < 24) {
    return rtf.format(diffHours, 'hour');
  }
  const diffDays = Math.round(diffHours / 24);
  if (Math.abs(diffDays) < 30) {
    return rtf.format(diffDays, 'day');
  }
  const diffMonths = Math.round(diffDays / 30);
  return rtf.format(diffMonths, 'month');
}

export function SessionCard({ session, onRename, onDelete }: SessionCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handleOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [menuOpen]);

  const formattedDate = formatSessionDateId(session.created_at);
  const relativeTime = formatRelativeTimeId(session.created_at);

  return (
    <article className="group relative flex min-h-[140px] flex-col justify-between gap-4 rounded-xl border border-border bg-surface p-5 shadow-[var(--shadow-sm)] transition-colors duration-150 hover:border-border-strong hover:bg-subtle/40">
      <div className="flex items-start justify-between gap-3">
        <h2 className="min-w-0 flex-1 text-base font-semibold leading-snug tracking-normal text-foreground">
          <Link
            to={`/sessions/${session.id}`}
            className="line-clamp-2 rounded-sm text-foreground transition-colors duration-150 group-hover:text-primary-soft-fg after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {session.title}
          </Link>
        </h2>

        <div className="relative z-10 -mt-1 -mr-1 shrink-0" ref={menuRef}>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="size-8 min-h-8 min-w-8 rounded-md text-muted-foreground hover:text-foreground"
            aria-label={`Menu sesi ${session.title}`}
            aria-expanded={menuOpen}
            aria-haspopup="menu"
            onClick={(e) => {
              e.stopPropagation();
              setMenuOpen((prev) => !prev);
            }}
          >
            <MoreVertical className="size-4" aria-hidden="true" />
          </Button>

          {menuOpen ? (
            <div
              role="menu"
              aria-label={`Opsi untuk ${session.title}`}
              className="absolute top-full right-0 z-20 mt-1 w-44 rounded-lg border border-border bg-surface p-1 shadow-[var(--shadow-md)]"
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onRename(session);
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-foreground transition-colors duration-150 hover:bg-subtle"
              >
                <Pencil className="size-3.5 text-muted-foreground" aria-hidden="true" />
                <span>Ubah Nama</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onDelete(session);
                }}
                className="flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm text-destructive transition-colors duration-150 hover:bg-danger-bg"
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                <span>Hapus Sesi</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-border pt-3 text-xs text-muted-foreground tabular-nums">
        <span className="inline-flex items-center gap-1.5">
          <FileText className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{session.document_count} dokumen</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <Network className="size-3.5 shrink-0" aria-hidden="true" />
          <span>{session.node_count} simpul</span>
        </span>
        <span
          className="ml-auto inline-flex items-center gap-1.5"
          title={relativeTime ? `Dibuat ${relativeTime}` : undefined}
        >
          <Calendar className="size-3.5 shrink-0" aria-hidden="true" />
          <time dateTime={session.created_at}>{formattedDate}</time>
        </span>
      </div>
    </article>
  );
}
