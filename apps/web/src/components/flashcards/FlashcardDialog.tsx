import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Layers,
  RotateCcw,
  Shuffle,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RawMapNode } from '@/components/map/layout';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import {
  buildFlashcardsFromNodes,
  countKnownFlashcards,
  shuffleFlashcards,
  type FlashcardItem,
  type FlashcardMark,
} from './flashcard-utils';

export interface FlashcardDialogProps {
  open: boolean;
  onClose: () => void;
  nodes: readonly RawMapNode[];
  selectedNodeId?: string | null;
}

type DeckScope = 'all' | 'subtree';

export function FlashcardDialog({ open, onClose, nodes, selectedNodeId }: FlashcardDialogProps) {
  const selectedNode = useMemo(
    () => (selectedNodeId ? (nodes.find((n) => n.id === selectedNodeId) ?? null) : null),
    [nodes, selectedNodeId],
  );

  const [scope, setScope] = useState<DeckScope>('all');
  const [deck, setDeck] = useState<FlashcardItem[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [marks, setMarks] = useState<Record<string, FlashcardMark>>({});
  const [completed, setCompleted] = useState(false);

  const baseCards = useMemo(() => {
    const scopeNode = scope === 'subtree' && selectedNode ? selectedNode.id : null;
    return buildFlashcardsFromNodes(nodes, scopeNode);
  }, [nodes, scope, selectedNode]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setScope(selectedNode ? 'subtree' : 'all');
  }, [open, selectedNode]);

  useEffect(() => {
    if (!open) {
      return;
    }
    setDeck(baseCards);
    setCurrentIndex(0);
    setFlipped(false);
    setMarks({});
    setCompleted(false);
  }, [open, baseCards]);

  const activeCard = deck[currentIndex] ?? null;
  const progress = useMemo(() => countKnownFlashcards(deck, marks), [deck, marks]);

  const handlePrev = useCallback(() => {
    setCompleted(false);
    setFlipped(false);
    setCurrentIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const handleNext = useCallback(() => {
    setFlipped(false);
    if (currentIndex + 1 >= deck.length) {
      setCompleted(true);
      return;
    }
    setCurrentIndex((prev) => prev + 1);
  }, [currentIndex, deck.length]);

  const handleMark = useCallback(
    (mark: FlashcardMark) => {
      if (!activeCard) {
        return;
      }
      setMarks((prev) => ({ ...prev, [activeCard.nodeId]: mark }));
      setFlipped(false);
      if (currentIndex + 1 >= deck.length) {
        setCompleted(true);
      } else {
        setCurrentIndex((prev) => prev + 1);
      }
    },
    [activeCard, currentIndex, deck.length],
  );

  const handleShuffle = useCallback(() => {
    setDeck((prev) => shuffleFlashcards(prev));
    setCurrentIndex(0);
    setFlipped(false);
    setCompleted(false);
  }, []);

  const handleRepeatLearning = useCallback(() => {
    const remaining = deck.filter((card) => marks[card.nodeId] !== 'known');
    if (remaining.length === 0) {
      return;
    }
    setDeck(remaining);
    setCurrentIndex(0);
    setFlipped(false);
    setCompleted(false);
  }, [deck, marks]);

  const handleRepeatAll = useCallback(() => {
    setDeck(baseCards);
    setCurrentIndex(0);
    setFlipped(false);
    setMarks({});
    setCompleted(false);
  }, [baseCards]);

  useEffect(() => {
    if (!open || deck.length === 0) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      const isInteractive =
        tag === 'BUTTON' ||
        tag === 'SELECT' ||
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'A';

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlePrev();
      } else if (event.key === 'ArrowRight' && !completed) {
        event.preventDefault();
        handleNext();
      } else if ((event.key === ' ' || event.key === 'Enter') && !isInteractive && !completed) {
        event.preventDefault();
        setFlipped((v) => !v);
      } else if (event.key === '1' && !completed && !isInteractive) {
        event.preventDefault();
        handleMark('learning');
      } else if (event.key === '2' && !completed && !isInteractive) {
        event.preventDefault();
        handleMark('known');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, deck.length, completed, handlePrev, handleNext, handleMark]);

  const currentMark = activeCard ? marks[activeCard.nodeId] : undefined;
  const notKnownCount = deck.filter((c) => marks[c.nodeId] !== 'known').length;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Mode Flashcard"
      footer={
        <div className="flex justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Tutup
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {selectedNode ? (
              <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <span>Cakupan:</span>
                <select
                  aria-label="Pilih cakupan flashcard"
                  value={scope}
                  onChange={(e) => setScope(e.target.value as DeckScope)}
                  className="h-8 rounded-md border border-border bg-subtle px-2 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <option value="all">Seluruh peta</option>
                  <option value="subtree">Cabang: {selectedNode.label}</option>
                </select>
              </label>
            ) : (
              <span className="text-muted-foreground text-xs">Cakupan: Seluruh peta</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {deck.length > 1 ? (
              <Button type="button" variant="secondary" size="sm" onClick={handleShuffle}>
                <Shuffle className="size-3.5" aria-hidden="true" />
                <span>Acak</span>
              </Button>
            ) : null}
            {deck.length > 0 ? (
              <span className="text-muted-foreground text-xs font-medium">
                {progress.known}/{deck.length} hafal
              </span>
            ) : null}
          </div>
        </div>

        {deck.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-subtle px-4 py-8 text-center">
            <Layers className="text-muted-foreground size-6" aria-hidden="true" />
            <p className="text-foreground text-sm font-medium">
              Belum ada simpul dengan penjelasan yang cukup untuk dijadikan flashcard.
            </p>
            <p className="text-muted-foreground text-xs">
              Simpul dengan detail kosong atau bertanda &ldquo;tidak disebutkan dalam materi&rdquo;
              dilewati otomatis.
            </p>
          </div>
        ) : completed ? (
          <div className="flex flex-col items-center gap-4 rounded-lg border border-border bg-subtle px-4 py-8 text-center">
            <CheckCircle2 className="size-8 text-emerald-600" aria-hidden="true" />
            <div className="flex flex-col gap-1">
              <p className="text-foreground text-base font-semibold">Sesi flashcard selesai!</p>
              <p className="text-muted-foreground text-sm">
                {progress.known} hafal &bull; {notKnownCount} belum hafal (status hanya tersimpan
                selama sesi ini).
              </p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {notKnownCount > 0 ? (
                <Button type="button" size="sm" onClick={handleRepeatLearning}>
                  <RotateCcw className="size-3.5" aria-hidden="true" />
                  <span>Ulangi yang belum hafal ({notKnownCount})</span>
                </Button>
              ) : null}
              <Button type="button" variant="secondary" size="sm" onClick={handleRepeatAll}>
                <span>Ulangi semua ({baseCards.length})</span>
              </Button>
            </div>
          </div>
        ) : activeCard ? (
          <>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Kartu {currentIndex + 1} dari {deck.length}
              </span>
              {currentMark ? (
                <span
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium',
                    currentMark === 'known'
                      ? 'bg-emerald-50 text-emerald-800'
                      : 'bg-amber-50 text-amber-800',
                  )}
                >
                  {currentMark === 'known' ? 'Ditandai: Hafal' : 'Ditandai: Belum hafal'}
                </span>
              ) : null}
            </div>

            <button
              type="button"
              aria-pressed={flipped}
              aria-label={
                flipped
                  ? `Sisi belakang kartu: ${activeCard.back}. Tekan untuk kembali ke depan.`
                  : `Sisi depan kartu: ${activeCard.front}. Tekan untuk melihat penjelasan.`
              }
              onClick={() => setFlipped((v) => !v)}
              className={cn(
                'flex min-h-[200px] w-full flex-col items-center justify-center gap-3 rounded-xl border p-6 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
                flipped
                  ? 'border-primary/40 bg-primary/5'
                  : 'border-border bg-subtle hover:border-primary/30',
              )}
            >
              <span className="text-muted-foreground text-[11px] font-semibold tracking-wider uppercase">
                {flipped ? 'Belakang (Penjelasan)' : 'Depan (Konsep)'}
              </span>
              <p
                className={cn(
                  'whitespace-pre-wrap text-foreground',
                  flipped ? 'text-sm leading-relaxed' : 'font-display text-lg font-semibold',
                )}
              >
                {flipped ? activeCard.back : activeCard.front}
              </p>
              <span className="text-muted-foreground mt-2 text-xs">
                Klik kartu atau tekan Spasi untuk membalik
              </span>
            </button>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={currentIndex === 0}
                onClick={handlePrev}
                aria-label="Kartu sebelumnya"
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                <span>Sebelumnya</span>
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => handleMark('learning')}
                >
                  <XCircle className="size-4 text-amber-600" aria-hidden="true" />
                  <span>Belum hafal</span>
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => handleMark('known')}
                >
                  <CheckCircle2 className="size-4" aria-hidden="true" />
                  <span>Hafal</span>
                </Button>
              </div>

              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handleNext}
                aria-label="Kartu berikutnya"
              >
                <span>Berikutnya</span>
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
