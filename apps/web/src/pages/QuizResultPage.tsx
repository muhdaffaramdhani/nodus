import type { AttemptResultDetailItem, AttemptResultResponse } from '@nodus/shared';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Loader2,
  MapPin,
  MinusCircle,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AppHeader } from '@/components/layout/AppHeader';
import { Button } from '@/components/ui/button';
import { getAttemptResult, retryWrongQuestions } from '@/lib/api';
import { cn } from '@/lib/utils';

function formatOptionLabel(item: AttemptResultDetailItem, value: string | null): string {
  if (value === null) {
    return 'Tidak dijawab';
  }
  if (item.type === 'tf') {
    return value === 'true' ? 'Benar' : 'Salah';
  }
  return value;
}

export function QuizResultPage() {
  const { sessionId, attemptId } = useParams<{ sessionId: string; attemptId: string }>();
  const navigate = useNavigate();

  const [result, setResult] = useState<AttemptResultResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [retryError, setRetryError] = useState<string | null>(null);

  const loadResult = useCallback(async () => {
    if (!attemptId) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const data = await getAttemptResult(attemptId);
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat hasil kuis.');
    } finally {
      setLoading(false);
    }
  }, [attemptId]);

  useEffect(() => {
    void loadResult();
  }, [loadResult]);

  const workspaceUrl = sessionId ? `/sessions/${sessionId}` : '/sessions';

  const handleRetryWrong = useCallback(async () => {
    if (!attemptId || !sessionId || retrying) {
      return;
    }
    setRetrying(true);
    setRetryError(null);
    try {
      const retryRes = await retryWrongQuestions(attemptId);
      void navigate(`/sessions/${sessionId}/quiz/${retryRes.quiz_id}`);
    } catch (err) {
      setRetryError(err instanceof Error ? err.message : 'Gagal menyiapkan kuis ulang.');
    } finally {
      setRetrying(false);
    }
  }, [attemptId, sessionId, retrying, navigate]);

  const wrongCount = result ? result.items.filter((item) => item.status === 'wrong').length : 0;
  const unansweredCount = result
    ? result.items.filter((item) => item.status === 'unanswered').length
    : 0;

  return (
    <div className="bg-background text-foreground flex min-h-screen flex-col">
      <AppHeader />

      <div className="bg-surface border-border flex items-center justify-between border-b px-4 py-2.5 sm:px-6">
        <Link
          to={workspaceUrl}
          className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm font-medium"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
          <span>Kembali ke Ruang Kerja</span>
        </Link>
        <h1 className="font-display text-foreground text-base font-semibold">Hasil Kuis</h1>
        <span className="w-24" aria-hidden="true" />
      </div>

      <main className="mx-auto flex w-full max-w-[1100px] flex-1 flex-col px-4 py-8 sm:px-8">
        {loading ? (
          <div
            className="flex flex-1 flex-col items-center justify-center gap-3"
            role="status"
            aria-live="polite"
          >
            <Loader2 className="text-primary size-8 animate-spin" aria-hidden="true" />
            <p className="text-muted-foreground text-sm font-medium">Memuat hasil kuis…</p>
          </div>
        ) : error || !result ? (
          <div className="mx-auto my-auto flex max-w-md flex-col items-center gap-4 rounded-xl border border-border bg-surface p-6 text-center shadow-sm">
            <AlertTriangle className="size-8 text-red-600" aria-hidden="true" />
            <p className="text-foreground text-sm font-medium">
              {error ?? 'Hasil kuis tidak ditemukan.'}
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => void loadResult()}>
                <RefreshCw className="size-4" aria-hidden="true" />
                <span>Coba lagi</span>
              </Button>
              <Button type="button" onClick={() => void navigate(workspaceUrl)}>
                Kembali
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-8 lg:flex-row">
            <section
              aria-label="Ringkasan Skor"
              className="border-border bg-surface flex w-full shrink-0 flex-col items-center gap-5 rounded-xl border p-8 text-center shadow-sm lg:w-[360px]"
            >
              <div className="bg-primary-soft-bg border-primary-soft-border flex size-28 flex-col items-center justify-center rounded-full border-4">
                <span className="font-display text-primary text-3xl font-bold tabular-nums">
                  {result.score}%
                </span>
              </div>

              <div className="space-y-1">
                <h2 className="font-display text-foreground text-xl font-semibold">
                  {result.correct_count} dari {result.total_count} benar
                </h2>
                <p className="text-muted-foreground text-sm">
                  {result.correct_count} benar, {wrongCount} salah
                  {unansweredCount > 0 ? `, ${unansweredCount} tidak dijawab` : ''}
                </p>
              </div>

              {wrongCount > 0 ? (
                <div className="flex w-full flex-col gap-2.5">
                  <Button
                    type="button"
                    className="w-full"
                    disabled={retrying}
                    onClick={() => void handleRetryWrong()}
                  >
                    {retrying ? (
                      <>
                        <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                        <span>Menyiapkan soal…</span>
                      </>
                    ) : (
                      <>
                        <RotateCcw className="size-4" aria-hidden="true" />
                        <span>Ulangi soal yang salah</span>
                      </>
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    className="w-full"
                    onClick={() =>
                      void navigate(`${workspaceUrl}?highlightAttempt=${result.attempt_id}`)
                    }
                  >
                    <MapPin className="size-4" aria-hidden="true" />
                    <span>Lihat di peta</span>
                  </Button>
                  {retryError ? (
                    <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                      {retryError}
                    </p>
                  ) : null}
                </div>
              ) : null}

              <Button
                type="button"
                variant="secondary"
                className="w-full"
                onClick={() => void navigate(workspaceUrl)}
              >
                Kembali ke Ruang Kerja
              </Button>
            </section>

            <section aria-label="Pembahasan Soal" className="min-w-0 flex-1 space-y-3">
              <h2 className="font-display text-foreground text-lg font-semibold">
                Pembahasan Soal ({result.items.length})
              </h2>

              <ul className="space-y-3">
                {result.items.map((item, idx) => {
                  const isCorrect = item.status === 'correct';
                  const isWrong = item.status === 'wrong';

                  return (
                    <li
                      key={item.question_id}
                      className="border-border bg-surface flex flex-col gap-3 rounded-xl border p-4 shadow-sm"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span
                            className={cn(
                              'mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full',
                              isCorrect
                                ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                                : isWrong
                                  ? 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400'
                                  : 'bg-subtle text-muted-foreground',
                            )}
                          >
                            {isCorrect ? (
                              <CheckCircle2 className="size-4" aria-hidden="true" />
                            ) : isWrong ? (
                              <XCircle className="size-4" aria-hidden="true" />
                            ) : (
                              <MinusCircle className="size-4" aria-hidden="true" />
                            )}
                          </span>
                          <p className="text-foreground text-sm font-semibold break-words">
                            {idx + 1}. {item.question}
                          </p>
                        </div>

                        <span
                          className={cn(
                            'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium',
                            isCorrect
                              ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                              : isWrong
                                ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                                : 'bg-subtle text-muted-foreground',
                          )}
                        >
                          {isCorrect ? 'Benar' : isWrong ? 'Salah' : 'Tidak dijawab'}
                        </span>
                      </div>

                      <div className="bg-subtle space-y-1.5 rounded-lg p-3 text-xs">
                        <p className="text-foreground break-words">
                          <span className="font-semibold">Jawaban Anda: </span>
                          {formatOptionLabel(item, item.selected_answer)}
                        </p>
                        {!isCorrect ? (
                          <p className="text-foreground break-words">
                            <span className="font-semibold">Kunci jawaban: </span>
                            {formatOptionLabel(item, item.correct_answer)}
                          </p>
                        ) : null}
                        <p className="text-muted-foreground leading-relaxed break-words">
                          <span className="text-foreground font-semibold">Penjelasan: </span>
                          {item.explanation}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
