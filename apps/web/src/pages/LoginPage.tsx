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
    <main className="grid min-h-dvh grid-cols-1 bg-background text-foreground lg:h-dvh lg:grid-cols-2 lg:overflow-hidden">
      {/* Kolom kiri: pengenalan produk & ilustrasi peta konsep (Figma M/A1/Login) */}
      <section className="hidden flex-col justify-center gap-6 border-r border-border bg-surface px-10 py-8 lg:flex xl:gap-8 xl:px-14">
        <div className="flex flex-col gap-3">
          <div className="flex items-center gap-2.5">
            <img
              src="/favicon.png"
              alt=""
              className="size-9 rounded-lg object-cover shadow-sm"
              aria-hidden="true"
            />
            <span className="font-display text-2xl font-bold text-foreground">Nodus</span>
          </div>

          <h1 className="font-display text-3xl font-bold leading-tight text-foreground">
            Ubah dokumen apa pun jadi peta konsep yang hidup.
          </h1>
          <p className="max-w-lg text-base leading-relaxed text-muted-foreground">
            Unggah PDF, dokumen, atau catatan, bangun pemahaman terstruktur yang terus bertumbuh,
            dan uji penguasaan lewat kuis adaptif.
          </p>
        </div>

        <div
          aria-hidden="true"
          className="rounded-2xl border border-primary-soft-border bg-surface p-4 shadow-sm"
        >
          <div className="mb-3 flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-soft-bg px-2.5 py-0.5 text-xs font-medium text-primary-soft-fg">
              <span className="size-1.5 rounded-full bg-primary" />
              Draf AI
            </span>
            <span className="text-xs font-medium text-muted-foreground">
              Sesi Biologi Sel &bull; 3 dokumen terhubung
            </span>
          </div>

          <svg
            viewBox="0 0 560 310"
            className="h-auto max-h-[38vh] w-full select-none"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            <defs>
              <filter id="nodus-glow" x="-20%" y="-20%" width="140%" height="140%">
                <feDropShadow
                  dx="0"
                  dy="0"
                  stdDeviation="4"
                  floodColor="#6C47FF"
                  floodOpacity="0.32"
                />
              </filter>
              <filter id="nodus-card-shadow" x="-10%" y="-10%" width="120%" height="130%">
                <feDropShadow
                  dx="0"
                  dy="2"
                  stdDeviation="3"
                  floodColor="#0F172A"
                  floodOpacity="0.06"
                />
              </filter>
              <filter id="nodus-mint-glow" x="-15%" y="-15%" width="130%" height="130%">
                <feDropShadow
                  dx="0"
                  dy="2"
                  stdDeviation="5"
                  floodColor="#10B981"
                  floodOpacity="0.2"
                />
              </filter>
            </defs>

            {/* Garis hierarki utama (glow ungu untuk jalur aktif) */}
            <path
              d="M 148 150 C 172 150, 168 62, 194 62"
              stroke="#6C47FF"
              strokeWidth="3"
              strokeLinecap="round"
              filter="url(#nodus-glow)"
            />
            <path
              d="M 148 150 C 172 150, 170 150, 194 150"
              stroke="#6C47FF"
              strokeWidth="2.5"
              strokeLinecap="round"
              filter="url(#nodus-glow)"
            />
            <path
              d="M 148 150 C 172 150, 168 242, 194 242"
              stroke="#CBD5E1"
              strokeWidth="1.75"
              strokeLinecap="round"
            />

            {/* Garis hierarki tingkat 2 */}
            <path
              d="M 342 62 C 368 62, 372 62, 396 62"
              stroke="#6C47FF"
              strokeWidth="3"
              strokeLinecap="round"
              filter="url(#nodus-glow)"
            />
            <path
              d="M 342 150 C 370 150, 368 214, 396 214"
              stroke="#CBD5E1"
              strokeWidth="1.75"
              strokeLinecap="round"
            />

            {/* Garis hubungan lintas-cabang putus-putus */}
            <path
              d="M 342 150 C 370 144, 372 90, 396 68"
              stroke="#7C5CFF"
              strokeWidth="1.75"
              strokeDasharray="5 5"
              strokeLinecap="round"
            />
            <rect
              x="336"
              y="102"
              width="74"
              height="24"
              rx="12"
              fill="#FFFFFF"
              stroke="#DDD6FE"
              strokeWidth="1.2"
              filter="url(#nodus-card-shadow)"
            />
            <text
              x="373"
              y="118"
              textAnchor="middle"
              fill="#6C47FF"
              fontSize="11"
              fontWeight="600"
              fontFamily="Plus Jakarta Sans, sans-serif"
            >
              butuh ATP
            </text>

            {/* Simpul Root: Biologi Sel */}
            <g filter="url(#nodus-card-shadow)">
              <rect x="14" y="126" width="134" height="48" rx="12" fill="#5B35F5" />
              <text
                x="28"
                y="155"
                fill="#FFFFFF"
                fontSize="13"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Biologi Sel
              </text>
              <circle cx="126" cy="150" r="10" fill="#4622D6" />
              <line
                x1="121"
                y1="150"
                x2="131"
                y2="150"
                stroke="#FFFFFF"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="14" cy="150" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
              <circle cx="148" cy="150" r="3" fill="#FFFFFF" stroke="#6C47FF" strokeWidth="1.4" />
            </g>

            {/* Simpul Anak 1: Membran Plasma */}
            <g filter="url(#nodus-card-shadow)">
              <rect
                x="194"
                y="34"
                width="148"
                height="56"
                rx="12"
                fill="#FFFFFF"
                stroke="#E2E8F0"
                strokeWidth="1.2"
              />
              <rect x="194" y="42" width="4" height="40" rx="2" fill="#6C47FF" />
              <text
                x="208"
                y="57"
                fill="#0F172A"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Membran
              </text>
              <text
                x="208"
                y="74"
                fill="#0F172A"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Plasma
              </text>
              <circle cx="320" cy="62" r="10" fill="#F1F5F9" />
              <line
                x1="315"
                y1="62"
                x2="325"
                y2="62"
                stroke="#64748B"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="194" cy="62" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
              <circle cx="342" cy="62" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
            </g>

            {/* Simpul Anak 2: Respirasi Seluler (dengan badge edit) */}
            <g filter="url(#nodus-card-shadow)">
              <rect
                x="194"
                y="122"
                width="148"
                height="56"
                rx="12"
                fill="#FFFFFF"
                stroke="#E2E8F0"
                strokeWidth="1.2"
              />
              <rect x="194" y="130" width="4" height="40" rx="2" fill="#6C47FF" />
              <text
                x="208"
                y="145"
                fill="#0F172A"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Respirasi
              </text>
              <text
                x="208"
                y="162"
                fill="#0F172A"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Seluler
              </text>
              <circle cx="320" cy="150" r="10" fill="#F1F5F9" />
              <line
                x1="315"
                y1="150"
                x2="325"
                y2="150"
                stroke="#64748B"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="194" cy="150" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
              <circle cx="342" cy="150" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
              {/* Badge pensil (edited_by_user) */}
              <circle cx="336" cy="122" r="10" fill="#FFFFFF" stroke="#DDD6FE" strokeWidth="1.2" />
              <path
                d="M 332.5 125.5 L 333.2 122.8 L 338.2 117.8 L 340.2 119.8 L 335.2 124.8 Z"
                stroke="#6C47FF"
                strokeWidth="1.25"
                strokeLinejoin="round"
              />
            </g>

            {/* Simpul Anak 3: Sintesis Protein (collapsed: 4 +) */}
            <g filter="url(#nodus-card-shadow)">
              <rect
                x="194"
                y="214"
                width="148"
                height="56"
                rx="12"
                fill="#FFFFFF"
                stroke="#E2E8F0"
                strokeWidth="1.2"
              />
              <rect x="194" y="222" width="4" height="40" rx="2" fill="#6C47FF" />
              <text
                x="208"
                y="237"
                fill="#0F172A"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Sintesis
              </text>
              <text
                x="208"
                y="254"
                fill="#0F172A"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Protein
              </text>
              <circle cx="295" cy="242" r="10" fill="#EDE9FE" />
              <text
                x="295"
                y="246"
                textAnchor="middle"
                fill="#6C47FF"
                fontSize="11"
                fontWeight="700"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                4
              </text>
              <circle cx="320" cy="242" r="10" fill="#F1F5F9" />
              <line
                x1="315"
                y1="242"
                x2="325"
                y2="242"
                stroke="#64748B"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <line
                x1="320"
                y1="237"
                x2="320"
                y2="247"
                stroke="#64748B"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="194" cy="242" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
              <circle cx="342" cy="242" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
            </g>

            {/* Simpul Cucu 1: Transpor Aktif (dengan badge BARU) */}
            <g filter="url(#nodus-card-shadow)">
              <rect
                x="396"
                y="34"
                width="144"
                height="56"
                rx="12"
                fill="#FFFFFF"
                stroke="#0EA5E9"
                strokeWidth="1.8"
              />
              <rect x="396" y="42" width="4" height="40" rx="2" fill="#0EA5E9" />
              <text
                x="410"
                y="57"
                fill="#0F172A"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Transpor
              </text>
              <text
                x="410"
                y="74"
                fill="#0F172A"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Aktif
              </text>
              <circle cx="518" cy="62" r="10" fill="#F1F5F9" />
              <line
                x1="513"
                y1="62"
                x2="523"
                y2="62"
                stroke="#64748B"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="396" cy="62" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
              <circle cx="540" cy="62" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
              {/* Badge BARU */}
              <rect
                x="488"
                y="24"
                width="44"
                height="18"
                rx="9"
                fill="#E0F2FE"
                stroke="#BAE6FD"
                strokeWidth="1"
              />
              <text
                x="510"
                y="36"
                textAnchor="middle"
                fill="#0369A1"
                fontSize="9.5"
                fontWeight="700"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                BARU
              </text>
            </g>

            {/* Simpul Cucu 2: Transpor Elektron (sorotan hijau lembut) */}
            <g filter="url(#nodus-mint-glow)">
              <rect
                x="396"
                y="186"
                width="144"
                height="56"
                rx="12"
                fill="#ECFDF5"
                stroke="#6EE7B7"
                strokeWidth="1.5"
              />
              <rect x="396" y="194" width="4" height="40" rx="2" fill="#10B981" />
              <text
                x="410"
                y="209"
                fill="#064E3B"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Transpor
              </text>
              <text
                x="410"
                y="226"
                fill="#064E3B"
                fontSize="12.5"
                fontWeight="600"
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                Elektron
              </text>
              <circle cx="518" cy="214" r="10" fill="#D1FAE5" />
              <line
                x1="513"
                y1="214"
                x2="523"
                y2="214"
                stroke="#047857"
                strokeWidth="1.6"
                strokeLinecap="round"
              />
              <circle cx="396" cy="214" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
              <circle cx="540" cy="214" r="3" fill="#FFFFFF" stroke="#94A3B8" strokeWidth="1.2" />
            </g>
          </svg>
        </div>
      </section>

      {/* Kolom kanan: kartu masuk (Figma M/A1 & M/A2) */}
      <section className="flex items-center justify-center px-4 py-10 sm:px-8 lg:px-16">
        <div className="flex w-full max-w-[400px] flex-col gap-6 rounded-2xl border border-border bg-surface px-7 py-9 shadow-md sm:px-8 sm:py-10">
          <div className="flex items-center gap-2 lg:hidden">
            <img
              src="/favicon.png"
              alt=""
              className="size-8 rounded-lg object-cover shadow-sm"
              aria-hidden="true"
            />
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
