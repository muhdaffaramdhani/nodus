import {
  SESSION_ATTEMPTS_LIMIT,
  type SessionAttemptSummary,
  type SessionAttemptsResponse,
} from '@nodus/shared';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  History,
  Info,
  Loader2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { listSessionAttempts } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  formatAttemptDate,
  formatAttemptSummaryText,
  getScoreBadgeMeta,
} from './quiz-history-utils';

export interface QuizHistoryDialogProps {
  open: boolean;
  onClose: () => void;
  sessionId: string;
}

function ScoreBadge({ score }: { score: number }) {
  const meta = getScoreBadgeMeta(score);
  const roundedScore = Math.round(score);

  const badgeStyle =
    meta.tier === 'high'
      ? 'border-success-border bg-success-bg text-success-fg'
      : meta.tier === 'medium'
        ? 'border-warning-border bg-warning-bg text-warning-fg'
        : 'border-danger-border bg-danger-bg text-danger-fg';

  const Icon = meta.tier === 'high' ? CheckCircle2 : meta.tier === 'medium' ? Info : AlertTriangle;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold',
        badgeStyle,
      )}
    >
      <Icon className="size-3.5 shrink-0" aria-hidden="true" />
      <span>Skor: {roundedScore}%</span>
      <span className="font-normal">({meta.label})</span>
    </span>
  );
}

export function QuizHistoryDialog({ open, onClose, sessionId }: QuizHistoryDialogProps) {
  const [data, setData] = useState<SessionAttemptsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await listSessionAttempts(sessionId);
      setData(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat kuis.');
    } finally {
      setLoading(false);
    }
  }, [sessionId]);

  useEffect(() => {
    if (!open) {
      return;
    }
    void loadHistory();
  }, [open, loadHistory]);

  const attempts: SessionAttemptSummary[] = data?.attempts ?? [];
  const totalAttempts = data?.total_attempts ?? 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Riwayat Kuis"
      footer={
        <div className="flex justify-end">
          <Button type="button" variant="secondary" onClick={onClose}>
            Tutup
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {!loading && !error && totalAttempts > SESSION_ATTEMPTS_LIMIT ? (
          <p className="text-muted-foreground text-xs">
            Menampilkan {SESSION_ATTEMPTS_LIMIT} riwayat terbaru dari {totalAttempts} pengerjaan.
          </p>
        ) : null}

        {loading ? (
          <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            <span>Memuat riwayat kuis...</span>
          </div>
        ) : null}

        {!loading && error ? (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-lg border border-danger-border bg-danger-bg p-4 text-sm text-danger-fg"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{error}</span>
            </div>
            <div>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => void loadHistory()}
              >
                Coba lagi
              </Button>
            </div>
          </div>
        ) : null}

        {!loading && !error && attempts.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-subtle px-4 py-8 text-center">
            <History className="text-muted-foreground size-6" aria-hidden="true" />
            <p className="text-foreground text-sm font-medium">
              Belum ada riwayat kuis untuk sesi ini.
            </p>
            <p className="text-muted-foreground text-xs">
              Selesaikan kuis terlebih dahulu untuk melihat riwayat skor Anda di sini.
            </p>
          </div>
        ) : null}

        {!loading && !error && attempts.length > 0 ? (
          <ul className="flex flex-col gap-2.5" aria-label="Daftar riwayat pengerjaan kuis">
            {attempts.map((item) => {
              const formattedDate = formatAttemptDate(item.created_at);
              const summaryText = formatAttemptSummaryText(item);
              const meta = getScoreBadgeMeta(item.score);

              return (
                <li
                  key={item.attempt_id}
                  aria-label={`Skor ${Math.round(item.score)} persen (${meta.label}), ${formattedDate}, ${summaryText}`}
                  className="flex flex-col gap-2 rounded-lg border border-border bg-subtle p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <ScoreBadge score={item.score} />
                    <time dateTime={item.created_at} className="text-muted-foreground text-xs">
                      {formattedDate}
                    </time>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-foreground text-sm">{summaryText}</p>
                    {item.quiz_id ? (
                      <Link
                        to={`/sessions/${sessionId}/quiz/${item.quiz_id}/result/${item.attempt_id}`}
                        onClick={onClose}
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      >
                        <span>Lihat hasil</span>
                        <ArrowRight className="size-3.5" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </Dialog>
  );
}
