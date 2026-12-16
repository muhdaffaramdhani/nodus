import type { QuestionType, QuizDifficultyFilter, QuizScope } from '@nodus/shared';
import { Loader2, Minus, Plus, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { RawMapNode } from '@/components/map/layout';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { generateQuiz } from '@/lib/api';
import { cn } from '@/lib/utils';

export interface QuizSetupDialogProps {
  open: boolean;
  onClose: () => void;
  sessionId: string;
  nodes: readonly RawMapNode[];
  initialNodeId?: string | null;
  onQuizCreated: (quizId: string) => void;
}

const DIFFICULTY_OPTIONS: ReadonlyArray<{ value: QuizDifficultyFilter; label: string }> = [
  { value: 'mixed', label: 'Campuran' },
  { value: 'easy', label: 'Mudah' },
  { value: 'medium', label: 'Sedang' },
  { value: 'hard', label: 'Sulit' },
];

export function QuizSetupDialog({
  open,
  onClose,
  sessionId,
  nodes,
  initialNodeId = null,
  onQuizCreated,
}: QuizSetupDialogProps) {
  const [scope, setScope] = useState<QuizScope>(initialNodeId ? 'subtree' : 'all');
  const [rootNodeId, setRootNodeId] = useState<string>(initialNodeId ?? nodes[0]?.id ?? '');
  const [count, setCount] = useState<number>(5);
  const [types, setTypes] = useState<QuestionType[]>(['mcq', 'tf']);
  const [difficulty, setDifficulty] = useState<QuizDifficultyFilter>('mixed');
  const [focusWeakNodes, setFocusWeakNodes] = useState<boolean>(false);
  const [generating, setGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
    if (initialNodeId) {
      setScope('subtree');
      setRootNodeId(initialNodeId);
    } else {
      setScope('all');
      setRootNodeId(nodes[0]?.id ?? '');
    }
  }, [open, initialNodeId, nodes]);

  const toggleType = (type: QuestionType) => {
    setTypes((prev) => {
      if (prev.includes(type)) {
        return prev.length > 1 ? prev.filter((t) => t !== type) : prev;
      }
      return [...prev, type];
    });
  };

  const handleSubmit = async () => {
    setGenerating(true);
    setError(null);
    try {
      const result = await generateQuiz(sessionId, {
        scope,
        root_node_id: scope === 'subtree' ? rootNodeId : undefined,
        count,
        types,
        difficulty,
        focus_weak_nodes: focusWeakNodes,
      });
      onQuizCreated(result.quiz_id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat soal kuis.');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!generating) {
          onClose();
        }
      }}
      title="Mulai Kuis"
      footer={
        <>
          <Button type="button" variant="secondary" disabled={generating} onClick={onClose}>
            Batal
          </Button>
          <Button
            type="button"
            disabled={generating || (scope === 'subtree' && !rootNodeId)}
            onClick={() => void handleSubmit()}
          >
            {generating ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Menyusun soal kuis…</span>
              </>
            ) : (
              <>
                <Sparkles className="size-4" aria-hidden="true" />
                <span>Mulai kuis</span>
              </>
            )}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {generating ? (
          <div
            role="status"
            aria-live="polite"
            className="bg-primary-soft-bg border-primary-soft-border text-primary-soft-fg flex items-center gap-2.5 rounded-md border px-3 py-2.5 text-sm font-medium"
          >
            <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden="true" />
            <span>Menyusun soal kuis dari simpul peta konsep…</span>
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}

        <div className="space-y-2">
          <span className="text-foreground block text-sm font-semibold">Cakupan</span>
          <div className="bg-subtle grid grid-cols-2 gap-1 rounded-md p-1">
            <button
              type="button"
              disabled={generating}
              onClick={() => setScope('all')}
              className={cn(
                'h-9 rounded-sm text-sm font-medium transition-colors',
                scope === 'all'
                  ? 'bg-surface text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Seluruh peta
            </button>
            <button
              type="button"
              disabled={generating}
              onClick={() => setScope('subtree')}
              className={cn(
                'h-9 rounded-sm text-sm font-medium transition-colors',
                scope === 'subtree'
                  ? 'bg-surface text-foreground shadow-sm'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              Cabang simpul
            </button>
          </div>

          {scope === 'subtree' ? (
            <select
              aria-label="Pilih simpul induk"
              disabled={generating}
              value={rootNodeId}
              onChange={(event) => setRootNodeId(event.target.value)}
              className="border-border bg-surface text-foreground h-10 w-full rounded-md border px-3 text-sm focus-visible:outline-2 focus-visible:outline-primary"
            >
              {nodes.map((node) => (
                <option key={node.id} value={node.id}>
                  {node.label}
                </option>
              ))}
            </select>
          ) : null}
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-foreground text-sm font-semibold">Jumlah soal</span>
            <div className="flex gap-1.5">
              {[3, 5, 10].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={generating}
                  onClick={() => setCount(preset)}
                  className={cn(
                    'rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors',
                    count === preset
                      ? 'border-primary bg-primary-soft-bg text-primary-soft-fg'
                      : 'border-border bg-surface text-muted-foreground hover:text-foreground',
                  )}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label="Kurangi jumlah soal"
              disabled={generating || count <= 1}
              onClick={() => setCount((c) => Math.max(1, c - 1))}
            >
              <Minus className="size-4" aria-hidden="true" />
            </Button>
            <div className="border-border bg-surface flex h-10 flex-1 items-center justify-center rounded-md border text-sm font-semibold tabular-nums">
              {count} soal
            </div>
            <Button
              type="button"
              variant="secondary"
              size="icon"
              aria-label="Tambah jumlah soal"
              disabled={generating || count >= 20}
              onClick={() => setCount((c) => Math.min(20, c + 1))}
            >
              <Plus className="size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="space-y-2">
          <span className="text-foreground block text-sm font-semibold">Tipe soal</span>
          <div className="grid grid-cols-2 gap-2">
            <label className="border-border bg-surface flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <input
                type="checkbox"
                disabled={generating}
                checked={types.includes('mcq')}
                onChange={() => toggleType('mcq')}
                className="accent-[var(--color-primary-600)]"
              />
              <span>Pilihan Ganda</span>
            </label>
            <label className="border-border bg-surface flex cursor-pointer items-center gap-2 rounded-md border px-3 py-2 text-sm">
              <input
                type="checkbox"
                disabled={generating}
                checked={types.includes('tf')}
                onChange={() => toggleType('tf')}
                className="accent-[var(--color-primary-600)]"
              />
              <span>Benar / Salah</span>
            </label>
          </div>
        </div>

        <div className="space-y-2">
          <span className="text-foreground block text-sm font-semibold">Kesulitan</span>
          <div className="bg-subtle grid grid-cols-4 gap-1 rounded-md p-1">
            {DIFFICULTY_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                disabled={generating}
                onClick={() => setDifficulty(opt.value)}
                className={cn(
                  'h-8 rounded-sm text-xs font-medium transition-colors',
                  difficulty === opt.value
                    ? 'bg-surface text-foreground shadow-sm'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <label className="border-border bg-subtle flex cursor-pointer items-center gap-2.5 rounded-md border px-3 py-2.5 text-sm">
          <input
            type="checkbox"
            disabled={generating}
            checked={focusWeakNodes}
            onChange={(event) => setFocusWeakNodes(event.target.checked)}
            className="accent-[var(--color-primary-600)]"
          />
          <span>Fokus pada simpul yang sering salah</span>
        </label>
      </div>
    </Dialog>
  );
}
