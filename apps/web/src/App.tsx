import { Loader2 } from 'lucide-react';
import { Suspense, lazy, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { AuthProvider, useAuth } from '@/lib/auth';
import { LoginPage } from '@/pages/LoginPage';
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

function RequireAuth({ children }: { children: ReactNode }) {
  const { mode, loading, isAuthenticated } = useAuth();

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          <span>Memeriksa sesi masuk...</span>
        </div>
      </main>
    );
  }

  if (mode === 'hosted' && !isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<Navigate to="/sessions" replace />} />
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/sessions"
            element={
              <RequireAuth>
                <SessionsPage />
              </RequireAuth>
            }
          />
          <Route
            path="/sessions/:sessionId"
            element={
              <RequireAuth>
                <SessionDetailPage />
              </RequireAuth>
            }
          />
          <Route
            path="/sessions/:sessionId/quiz/:quizId"
            element={
              <RequireAuth>
                <QuizPage />
              </RequireAuth>
            }
          />
          <Route
            path="/sessions/:sessionId/results/:attemptId"
            element={
              <RequireAuth>
                <QuizResultPage />
              </RequireAuth>
            }
          />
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
            element={
              <RequireAuth>
                <PlaceholderPage title="Mode Kuis" subtitle="Kuis terhubung ke simpul peta." />
              </RequireAuth>
            }
          />
          <Route
            path="/admin"
            element={
              <RequireAuth>
                <PlaceholderPage title="Admin Allowlist" subtitle="Pengelolaan akses." />
              </RequireAuth>
            }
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
    </AuthProvider>
  );
}
