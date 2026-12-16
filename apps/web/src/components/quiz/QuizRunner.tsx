import type { PublicQuizQuestion } from '@nodus/shared';
import { AlertTriangle, ArrowRight, CheckCircle2, Loader2, WifiOff, XCircle } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { checkQuizAnswer, type CheckedAnswerItem } from '@/lib/api';
import { cn } from '@/lib/utils';

export interface QuizRunnerProps {
  quizId: string;
  requestedCount: number;
  questions: readonly PublicQuizQuestion[];
  initialCheckedAnswers: readonly CheckedAnswerItem[];
  onFinish: () => void;
}

interface OptionEntry {
  value: string;
  displayLabel: string;
  shortcut: string;
}

function getQuestionOptions(question: PublicQuizQuestion): OptionEntry[] {
  if (question.type === 'tf') {
    return [
      { value: 'true', displayLabel: 'Benar', shortcut: '1' },
      { value: 'false', displayLabel: 'Salah', shortcut: '2' },
    ];
  }
  return (question.options ?? []).map((opt, idx) => ({
    value: opt,
    displayLabel: opt,
    shortcut: String(idx + 1),
  }));
}

function formatAnswerDisplay(question: PublicQuizQuestion, answerValue: string): string {
  if (question.type === 'tf') {
    return answerValue === 'true' ? 'Benar' : 'Salah';
  }
  return answerValue;
}

export function QuizRunner({
  quizId,
  requestedCount,
  questions,
  initialCheckedAnswers,
  onFinish,
}: QuizRunnerProps) {
  const [checkedByQuestionId, setCheckedByQuestionId] = useState<Record<string, CheckedAnswerItem>>(
    () => {
      const map: Record<string, CheckedAnswerItem> = {};
      for (const item of initialCheckedAnswers) {
        map[item.question_id] = item;
      }
      return map;
    },
  );

  // Mulai dari soal pertama yang belum diperiksa jika user me-refresh di tengah kuis
  const [currentIndex, setCurrentIndex] = useState<number>(() => {
    const checkedSet = new Set(initialCheckedAnswers.map((a) => a.question_id));
    const firstUnanswered = questions.findIndex((q) => !checkedSet.has(q.id));
    return firstUnanswered >= 0 ? firstUnanswered : 0;
  });

  const [selectedByQuestionId, setSelectedByQuestionId] = useState<Record<string, string>>(() => {
    const map: Record<string, string> = {};
    for (const item of initialCheckedAnswers) {
      map[item.question_id] = item.selected_answer;
    }
    return map;
  });

  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [completed, setCompleted] = useState(false);

  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const currentQuestion = questions[currentIndex];
  const currentChecked = currentQuestion ? checkedByQuestionId[currentQuestion.id] : undefined;
  const currentSelected = currentQuestion ? selectedByQuestionId[currentQuestion.id] : undefined;

  const options = useMemo(
    () => (currentQuestion ? getQuestionOptions(currentQuestion) : []),
    [currentQuestion],
  );

  // Fokuskan judul soal setiap kali berpindah ke soal lain
  useEffect(() => {
    if (!completed) {
      headingRef.current?.focus();
    }
  }, [currentIndex, completed]);

  const handleSelectOption = useCallback(
    (value: string) => {
      if (!currentQuestion || currentChecked || checking) {
        return;
      }
      setCheckError(null);
      setSelectedByQuestionId((prev) => ({
        ...prev,
        [currentQuestion.id]: value,
      }));
    },
    [currentQuestion, currentChecked, checking],
  );

  const handleCheckAnswer = useCallback(async () => {
    if (!currentQuestion || !currentSelected || currentChecked || checking) {
      return;
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setCheckError('Koneksi terputus (offline). Periksa koneksi lalu coba lagi.');
      return;
    }

    setChecking(true);
    setCheckError(null);
    try {
      const result = await checkQuizAnswer(quizId, {
        question_id: currentQuestion.id,
        selected_answer: currentSelected,
      });
      setCheckedByQuestionId((prev) => ({
        ...prev,
        [currentQuestion.id]: result,
      }));
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : 'Gagal memeriksa jawaban.');
    } finally {
      setChecking(false);
    }
  }, [quizId, currentQuestion, currentSelected, currentChecked, checking]);

  const handleNext = useCallback(() => {
    if (currentIndex + 1 < questions.length) {
      setCheckError(null);
      setCurrentIndex((idx) => idx + 1);
    } else {
      setCompleted(true);
    }
  }, [currentIndex, questions.length]);

  useEffect(() => {
    if (completed || !currentQuestion) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }

      if (!currentChecked && !checking) {
        const keyNum = Number(event.key);
        if (Number.isInteger(keyNum) && keyNum >= 1 && keyNum <= options.length) {
          event.preventDefault();
          handleSelectOption(options[keyNum - 1]!.value);
          return;
        }
        if (currentQuestion.type === 'tf') {
          const lower = event.key.toLowerCase();
          if (lower === 'b') {
            event.preventDefault();
            handleSelectOption('true');
            return;
          }
          if (lower === 's') {
            event.preventDefault();
            handleSelectOption('false');
            return;
          }
        }
      }

      if (event.key === 'Enter') {
        if (!currentChecked && currentSelected && !checking) {
          event.preventDefault();
          void handleCheckAnswer();
        } else if (currentChecked) {
          event.preventDefault();
          handleNext();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    completed,
    currentQuestion,
    currentChecked,
    currentSelected,
    checking,
    options,
    handleSelectOption,
    handleCheckAnswer,
    handleNext,
  ]);

  if (completed) {
    return (
      <div className="mx-auto flex w-full max-w-[640px] flex-col items-center gap-4 rounded-xl border border-border bg-surface p-8 text-center shadow-sm">
        <div className="bg-primary-soft-bg text-primary flex size-12 items-center justify-center rounded-full">
          <CheckCircle2 className="size-6" aria-hidden="true" />
        </div>
        <h2 className="font-display text-foreground text-xl font-semibold">Sesi latihan selesai</h2>
        <p className="text-muted-foreground text-sm">
          Semua {questions.length} soal pada percobaan ini telah diperiksa dan dicatat di server.
        </p>
        <Button type="button" onClick={onFinish}>
          Kembali ke Ruang Kerja
        </Button>
      </div>
    );
  }

  if (!currentQuestion) {
    return null;
  }

  const isOfflineError = typeof navigator !== 'undefined' && !navigator.onLine;

  return (
    <div className="mx-auto flex w-full max-w-[720px] flex-col gap-5">
      {questions.length < requestedCount ? (
        <div
          role="status"
          className="border-border bg-subtle text-muted-foreground rounded-md border px-3 py-2 text-xs font-medium"
        >
          Tersedia {questions.length} dari {requestedCount} soal yang diminta.
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Progres soal">
          {questions.map((q, idx) => {
            const ans = checkedByQuestionId[q.id];
            const isCurrent = idx === currentIndex;
            return (
              <span
                key={q.id}
                aria-current={isCurrent ? 'step' : undefined}
                className={cn(
                  'flex size-7 items-center justify-center rounded-full border text-xs font-semibold transition-colors',
                  isCurrent
                    ? 'border-primary-soft-border bg-primary text-primary-foreground'
                    : ans
                      ? ans.is_correct
                        ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                        : 'border-red-300 bg-red-50 text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
                      : 'border-border bg-subtle text-muted-foreground',
                )}
              >
                {idx + 1}
              </span>
            );
          })}
        </div>

        <span className="text-muted-foreground text-sm font-medium tabular-nums">
          Soal {currentIndex + 1} dari {questions.length}
        </span>
      </div>

      <article className="border-border bg-surface flex flex-col gap-5 rounded-xl border p-6 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground text-xs font-semibold tracking-[0.44px] uppercase">
            SOAL {currentIndex + 1} DARI {questions.length}
          </span>
          <span className="bg-primary-soft-bg text-primary-soft-fg rounded-full px-2.5 py-0.5 text-xs font-medium">
            {currentQuestion.type === 'mcq' ? 'Pilihan Ganda' : 'Benar / Salah'}
          </span>
        </div>

        <h2
          ref={headingRef}
          tabIndex={-1}
          className="font-display text-foreground text-lg leading-snug font-semibold break-words focus:outline-none"
        >
          {currentQuestion.question}
        </h2>

        <div className="flex flex-col gap-2.5" role="radiogroup" aria-label="Pilihan jawaban">
          {options.map((opt) => {
            const isSelected = currentSelected === opt.value;
            const isCorrectOption = currentChecked && currentChecked.correct_answer === opt.value;
            const isWrongSelected = currentChecked && isSelected && !currentChecked.is_correct;

            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={Boolean(currentChecked || checking)}
                onClick={() => handleSelectOption(opt.value)}
                className={cn(
                  'flex w-full items-center gap-3 rounded-lg border px-4 py-3 text-left text-sm transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-default',
                  isCorrectOption
                    ? 'border-2 border-emerald-600 bg-emerald-50 text-emerald-950 dark:border-emerald-500 dark:bg-emerald-950/40 dark:text-emerald-100'
                    : isWrongSelected
                      ? 'border-2 border-red-600 bg-red-50 text-red-950 dark:border-red-500 dark:bg-red-950/40 dark:text-red-100'
                      : isSelected
                        ? 'border-2 border-primary bg-primary-soft-bg text-foreground'
                        : 'border-border bg-surface text-foreground hover:bg-subtle',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    'flex size-6 shrink-0 items-center justify-center rounded-md border text-xs font-semibold',
                    isSelected
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-subtle text-muted-foreground',
                  )}
                >
                  {opt.shortcut}
                </span>
                <span className="flex-1 break-words font-medium">{opt.displayLabel}</span>
                {isCorrectOption ? (
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                ) : isWrongSelected ? (
                  <XCircle className="size-4 shrink-0 text-red-600" aria-hidden="true" />
                ) : null}
              </button>
            );
          })}
        </div>

        {checkError ? (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            {isOfflineError ? (
              <WifiOff className="size-4 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="size-4 shrink-0" aria-hidden="true" />
            )}
            <span className="flex-1">{checkError}</span>
          </div>
        ) : null}

        {currentChecked ? (
          <div
            role="status"
            aria-live="polite"
            className={cn(
              'flex flex-col gap-2 rounded-lg border p-4 text-sm',
              currentChecked.is_correct
                ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100'
                : 'border-red-300 bg-red-50 text-red-950 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100',
            )}
          >
            <div className="flex items-center gap-2 font-semibold">
              {currentChecked.is_correct ? (
                <>
                  <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                  <span>Jawaban benar!</span>
                </>
              ) : (
                <>
                  <XCircle className="size-4 shrink-0 text-red-600" aria-hidden="true" />
                  <span>
                    Jawaban kurang tepat. Kunci:{' '}
                    {formatAnswerDisplay(currentQuestion, currentChecked.correct_answer)}
                  </span>
                </>
              )}
            </div>
            <p className="leading-relaxed break-words">{currentChecked.explanation}</p>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <p className="text-muted-foreground text-xs">
            Pintasan: tekan 1–{options.length} untuk memilih, Enter untuk{' '}
            {currentChecked ? 'lanjut' : 'periksa'}.
          </p>

          {!currentChecked ? (
            <Button
              type="button"
              disabled={!currentSelected || checking}
              onClick={() => void handleCheckAnswer()}
            >
              {checking ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  <span>Memeriksa…</span>
                </>
              ) : (
                <span>Periksa jawaban</span>
              )}
            </Button>
          ) : (
            <Button type="button" onClick={handleNext}>
              <span>{currentIndex + 1 < questions.length ? 'Soal berikutnya' : 'Selesai'}</span>
              <ArrowRight className="size-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </article>
    </div>
  );
}
