import { X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

export interface MobileBottomSheetProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

export function MobileBottomSheet({ open, onClose, title, children }: MobileBottomSheetProps) {
  const panelRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    panelRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-40 flex items-end bg-black/40 md:hidden"
      role="dialog"
      aria-modal="true"
      aria-label={title ?? 'Panel detail'}
      onClick={onClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="bg-surface border-border flex max-h-[82vh] w-full flex-col overflow-hidden rounded-t-2xl border-t shadow-lg focus:outline-none"
      >
        <div className="flex flex-col items-center pt-2 pb-1">
          <span className="bg-border-strong h-1 w-10 rounded-full" aria-hidden="true" />
        </div>
        {title ? (
          <div className="border-border flex items-center justify-between border-b px-4 py-2.5">
            <h2 className="font-display text-foreground text-base font-semibold">{title}</h2>
            <Button variant="ghost" size="icon" aria-label="Tutup panel" onClick={onClose}>
              <X className="size-4" aria-hidden="true" />
            </Button>
          </div>
        ) : null}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}
