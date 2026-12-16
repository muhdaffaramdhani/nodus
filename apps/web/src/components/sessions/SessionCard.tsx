import { FileText, MoreVertical, Pencil, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import type { SessionItem } from '@/lib/api';

export interface SessionCardProps {
  session: SessionItem;
  onRename: (session: SessionItem) => void;
  onDelete: (session: SessionItem) => void;
}

function formatDateId(iso: string): string {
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
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [menuOpen]);

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-lg border border-border bg-surface shadow-sm transition-all hover:border-[var(--color-primary-500)] hover:shadow-md">
      <Link
        to={`/sessions/${session.id}`}
        className="block h-24 w-full bg-subtle focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-primary"
        aria-label={`Buka sesi ${session.title}`}
      >
        {/* Thumbnail mini peta konsep sesuai Figma AppSessionCard */}
        <svg viewBox="0 0 280 96" className="h-full w-full" aria-hidden="true">
          <path
            d="M88 56 C114 56, 114 27, 140 27"
            fill="none"
            stroke="var(--color-border-strong)"
            strokeWidth="1.5"
          />
          <path
            d="M88 56 L140 48"
            fill="none"
            stroke="var(--color-border-strong)"
            strokeWidth="1.5"
          />
          <path
            d="M88 56 C114 56, 114 69, 140 69"
            fill="none"
            stroke="var(--color-border-strong)"
            strokeWidth="1.5"
          />
          <rect x="48" y="48" width="40" height="16" rx="4" fill="var(--color-primary-600)" />
          <rect
            x="140"
            y="20"
            width="56"
            height="14"
            rx="4"
            fill="var(--color-bg-surface)"
            stroke="var(--color-border-strong)"
          />
          <rect
            x="140"
            y="41"
            width="56"
            height="14"
            rx="4"
            fill="var(--color-bg-surface)"
            stroke="var(--color-border-strong)"
          />
          <rect
            x="140"
            y="62"
            width="56"
            height="14"
            rx="4"
            fill="var(--color-bg-surface)"
            stroke="var(--color-border-strong)"
          />
        </svg>
      </Link>

      <div className="flex flex-col gap-2 p-4">
        <div className="flex items-start justify-between gap-2">
          <Link
            to={`/sessions/${session.id}`}
            className="line-clamp-2 flex-1 text-sm font-semibold leading-[22px] text-foreground hover:text-primary"
          >
            {session.title}
          </Link>

          <div className="relative shrink-0" ref={menuRef}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Menu sesi ${session.title}`}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((prev) => !prev)}
            >
              <MoreVertical className="size-4" />
            </Button>

            {menuOpen ? (
              <div
                role="menu"
                className="absolute right-0 bottom-full z-20 mb-1 w-40 rounded-md border border-border bg-surface p-1 shadow-md"
              >
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs font-medium text-foreground hover:bg-subtle"
                  onClick={() => {
                    setMenuOpen(false);
                    onRename(session);
                  }}
                >
                  <Pencil className="size-3.5" />
                  Ganti Nama
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="flex w-full cursor-pointer items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                  onClick={() => {
                    setMenuOpen(false);
                    onDelete(session);
                  }}
                >
                  <Trash2 className="size-3.5" />
                  Hapus Sesi
                </button>
              </div>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <FileText className="size-4 shrink-0" aria-hidden="true" />
          <span>{session.document_count} dokumen</span>
          <span aria-hidden="true">·</span>
          <span>{formatDateId(session.created_at)}</span>
        </div>
      </div>
    </article>
  );
}
