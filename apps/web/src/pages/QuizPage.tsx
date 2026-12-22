import { AlertTriangle, ArrowLeft, Loader2, RefreshCw } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { AppHeader } from '@/components/layout/AppHeader';
import { QuizRunner } from '@/components/quiz/QuizRunner';
import { Button } from '@/components/ui/button';
import { getQuiz, submitQuizAttempt, type GetQuizResponse } from '@/lib/api';

export function QuizPage() {
  const { sessionId, quizId } = useParams<{ sessionId: string; quizId: string }>();
  const navigate = useNavigate();

  const [quiz, setQuiz] = useState<GetQuizResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const loadQuiz = useCallback(async () => {
    if (!quizId) {
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await getQuiz(quizId);
      setQuiz(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat kuis.');
    } finally {
      setLoading(false);
    }
  }, [quizId]);

  useEffect(() => {
    void loadQuiz();
  }, [loadQuiz]);

  const handleSubmitAttempt = useCallback(async () => {
    if (!quizId || !sessionId || submitting) {
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await submitQuizAttempt(quizId);
      void navigate(`/sessions/${sessionId}/results/${result.attempt_id}`);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Gagal mengirim hasil kuis.');
    } finally {
      setSubmitting(false);
    }
  }, [quizId, sessionId, submitting, navigate]);

  const workspaceUrl = sessionId ? `/sessions/${sessionId}` : '/sessions';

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
      </div>

      <main className="flex flex-1 flex-col items-center justify-center px-4 py-8 sm:px-8">
        {loading ? (
          <div className="flex flex-col items-center gap-3" role="status" aria-live="polite">
            <Loader2 className="text-primary size-8 animate-spin" aria-hidden="true" />
            <p className="text-muted-foreground text-sm font-medium">Memuat soal kuis…</p>
          </div>
        ) : error || !quiz ? (
          <div className="border-border bg-surface flex max-w-md flex-col items-center gap-4 rounded-xl border p-6 text-center shadow-sm">
            <AlertTriangle className="size-8 text-danger-fg" aria-hidden="true" />
            <p className="text-foreground text-sm font-medium">
              {error ?? 'Kuis tidak ditemukan.'}
            </p>
            <div className="flex gap-2">
              <Button type="button" variant="secondary" onClick={() => void loadQuiz()}>
                <RefreshCw className="size-4" aria-hidden="true" />
                <span>Coba lagi</span>
              </Button>
              <Button type="button" onClick={() => void navigate(workspaceUrl)}>
                Kembali
              </Button>
            </div>
          </div>
        ) : (
          <QuizRunner
            quizId={quiz.quiz_id}
            requestedCount={quiz.requested_count}
            questions={quiz.questions}
            initialCheckedAnswers={quiz.checked_answers}
            onFinish={handleSubmitAttempt}
            submitting={submitting}
            submitError={submitError}
          />
        )}
      </main>
    </div>
  );
}
