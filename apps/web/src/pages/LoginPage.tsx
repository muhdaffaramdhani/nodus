import { AlertCircle, Loader2 } from 'lucide-react';
import { Navigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/lib/auth';

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden="true">
      <path
        fill="currentColor"
        d="M21.35 11.1h-9.17v2.98h5.27c-.23 1.49-1.72 4.37-5.27 4.37-3.17 0-5.76-2.63-5.76-5.87s2.59-5.87 5.76-5.87c1.81 0 3.02.77 3.71 1.43l2.53-2.44C16.8 4.19 14.7 3.25 12.18 3.25 7.2 3.25 3.17 7.28 3.17 12.26s4.03 9.01 9.01 9.01c5.2 0 8.65-3.65 8.65-8.8 0-.59-.06-1.04-.14-1.37z"
      />
    </svg>
  );
}

export function LoginPage() {
  const { mode, loading, isAuthenticated, authError, signingIn, signInWithGoogle } = useAuth();

  if (loading) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-background px-4 text-foreground">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden="true" />
          <span>Memuat autentikasi...</span>
        </div>
      </main>
    );
  }

  if (mode === 'local' || isAuthenticated) {
    return <Navigate to="/sessions" replace />;
  }

  return (
    <main className="grid min-h-screen grid-cols-1 bg-background text-foreground lg:grid-cols-2">
      {/* Kolom kiri: pengenalan produk & ilustrasi peta konsep (Figma M/A1/Login) */}
      <section className="hidden flex-col justify-center gap-10 border-r border-border bg-surface px-14 py-12 lg:flex">
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-sm">
              <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden="true">
                <circle cx="7" cy="12" r="3" fill="currentColor" />
                <circle cx="17" cy="7" r="2.5" fill="currentColor" opacity="0.9" />
                <circle cx="17" cy="17" r="2.5" fill="currentColor" opacity="0.9" />
                <path
                  d="M9.7 10.8L14.7 8.1M9.7 13.2L14.7 15.9"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="font-display text-2xl font-bold text-foreground">Nodus</span>
          </div>

          <h1 className="font-display text-3xl font-bold leading-tight text-foreground">
            Ubah materi kuliah jadi peta konsep yang hidup.
          </h1>
          <p className="max-w-lg text-base leading-relaxed text-muted-foreground">
            Unggah dokumen kuliah, bangun pemahaman terstruktur yang terus bertumbuh, dan uji
            penguasaan lewat kuis adaptif.
          </p>
        </div>

        <div
          aria-hidden="true"
          className="rounded-2xl border border-primary-soft-border bg-surface p-5 shadow-sm"
        >
          <div className="mb-5 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft-bg px-2.5 py-0.5 text-xs font-medium text-primary-soft-fg">
              <span className="size-1.5 rounded-full bg-primary" />
              Draf AI
            </span>
            <span className="text-xs font-medium text-muted-foreground">
              Sesi Biologi Sel &bull; 3 dokumen terhubung
            </span>
          </div>

          <div className="grid grid-cols-3 items-center gap-4">
            <div className="rounded-xl border border-primary bg-primary px-3 py-2.5 text-sm font-semibold text-primary-foreground shadow-sm">
              Biologi Sel
            </div>
            <div className="flex flex-col gap-3">
              <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold text-foreground shadow-sm">
                Membran Plasma
              </div>
              <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold text-foreground shadow-sm">
                Respirasi Seluler
              </div>
              <div className="rounded-xl border border-border bg-surface px-3 py-2 text-xs font-semibold text-foreground shadow-sm">
                Sintesis Protein
              </div>
            </div>
            <div className="flex flex-col gap-3">
              <div className="rounded-xl border border-sky-400 bg-surface px-3 py-2 text-xs font-semibold text-foreground shadow-sm">
                Transpor Aktif
              </div>
              <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900 shadow-sm">
                Transpor Elektron
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Kolom kanan: kartu masuk (Figma M/A1 & M/A2) */}
      <section className="flex items-center justify-center px-4 py-10 sm:px-8 lg:px-16">
        <div className="flex w-full max-w-[400px] flex-col gap-6 rounded-2xl border border-border bg-surface px-7 py-9 shadow-md sm:px-8 sm:py-10">
          <div className="flex items-center gap-2 lg:hidden">
            <span className="flex size-8 items-center justify-center rounded-md bg-primary text-primary-foreground">
              <svg viewBox="0 0 24 24" className="size-4" fill="none" aria-hidden="true">
                <circle cx="7" cy="12" r="3" fill="currentColor" />
                <circle cx="17" cy="7" r="2.5" fill="currentColor" opacity="0.9" />
                <circle cx="17" cy="17" r="2.5" fill="currentColor" opacity="0.9" />
                <path
                  d="M9.7 10.8L14.7 8.1M9.7 13.2L14.7 15.9"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                />
              </svg>
            </span>
            <span className="font-display text-lg font-bold text-foreground">Nodus</span>
          </div>

          <div className="flex flex-col gap-1">
            <h2 className="font-display text-2xl font-semibold text-foreground">Masuk</h2>
            <p className="text-sm text-muted-foreground">
              Gunakan akun Google yang terdaftar pada daftar akses.
            </p>
          </div>

          {authError ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{authError}</span>
            </div>
          ) : null}

          <Button
            type="button"
            variant="primary"
            className="h-12 w-full justify-center text-sm font-semibold"
            disabled={signingIn}
            onClick={() => void signInWithGoogle()}
          >
            {signingIn ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Mengarahkan ke Google...</span>
              </>
            ) : (
              <>
                <GoogleMark />
                <span>Masuk dengan Google</span>
              </>
            )}
          </Button>

          <div className="flex flex-col gap-4">
            <div className="h-px w-full bg-border" />
            <p className="text-center text-xs font-medium text-muted-foreground">
              Akses terbatas untuk pengguna terdaftar. Pendaftaran publik dinonaktifkan.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
