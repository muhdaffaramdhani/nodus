import { Suspense, lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { QuizPage } from '@/pages/QuizPage';
import { QuizResultPage } from '@/pages/QuizResultPage';
import { SessionDetailPage } from '@/pages/SessionDetailPage';
import { SessionsPage } from '@/pages/SessionsPage';

const DevMapPreviewPage = import.meta.env.DEV ? lazy(() => import('@/pages/MapPreviewPage')) : null;

function PlaceholderPage({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
      <section className="w-full max-w-md rounded-lg border border-border bg-surface p-6 shadow-sm">
        <div className="mb-3 inline-flex items-center rounded-full border border-primary-soft-border bg-primary-soft-bg px-3 py-1 text-xs font-semibold text-primary-soft-fg">
          Nodus
        </div>
        <h1 className="font-display text-2xl font-semibold text-foreground">{title}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>
      </section>
    </main>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Navigate to="/sessions" replace />} />
        <Route
          path="/login"
          element={<PlaceholderPage title="Masuk ke Nodus" subtitle="Halaman login." />}
        />
        <Route path="/sessions" element={<SessionsPage />} />
        <Route path="/sessions/:sessionId" element={<SessionDetailPage />} />
        <Route path="/sessions/:sessionId/quiz/:quizId" element={<QuizPage />} />
        <Route path="/sessions/:sessionId/results/:attemptId" element={<QuizResultPage />} />
        {DevMapPreviewPage ? (
          <Route
            path="/map-preview"
            element={
              <Suspense fallback={null}>
                <DevMapPreviewPage />
              </Suspense>
            }
          />
        ) : null}
        <Route
          path="/sessions/:sessionId/quiz"
          element={<PlaceholderPage title="Mode Kuis" subtitle="Kuis terhubung ke simpul peta." />}
        />
        <Route
          path="/admin"
          element={<PlaceholderPage title="Admin Allowlist" subtitle="Pengelolaan akses." />}
        />
        <Route
          path="*"
          element={
            <PlaceholderPage
              title="Halaman Tidak Ditemukan"
              subtitle="Rute yang Anda tuju tidak tersedia."
            />
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
