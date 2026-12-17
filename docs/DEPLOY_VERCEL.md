# Panduan Deploy ke Vercel (Mode Hosted)

Panduan ini menjelaskan langkah deploy Nodus ke **Vercel** (frontend statis + API serverless dalam satu proyek) menggunakan **Supabase** (Auth, Postgres, Storage).

---

## 1. Persiapan Supabase (Sebelum Deploy)

1. **Database Postgres & Connection String**
   - Gunakan **Session Pooler** (port `5432`) **hanya** untuk menjalankan migrasi dan seed admin dari mesin lokal/CI manual.
   - Gunakan **Transaction Pooler** (port `6543`, dengan `?pgbouncer=true` jika diperlukan atau konfigurasi pool `prepare: false` yang sudah aktif di server) untuk `DATABASE_URL` di Vercel Serverless.
2. **Migrasi Skema & Seed Admin Awal (Manual)**
   - Isi `.env` lokal sementara dengan `APP_MODE=hosted`, `DATABASE_URL` (Session Pooler port `5432`), dan `ADMIN_EMAILS`.
   - Jalankan migrasi dan seed admin secara berurutan:
     ```bash
     pnpm --filter @nodus/server db:migrate
     pnpm --filter @nodus/server db:seed-admin
     ```
   - Skrip `db:seed-admin` bersifat idempoten (`ON CONFLICT DO NOTHING`) dan tidak pernah mengaktifkan kembali atau menaikkan role akun yang sudah ada.
   - Kembalikan `.env` lokal ke `APP_MODE=local` setelah selesai agar key produksi tidak tertinggal.
3. **Storage Bucket**
   - Pastikan bucket privat bernama `documents` sudah dibuat di Supabase Storage (`Public bucket = OFF`).

---

## 2. Konfigurasi Proyek Vercel

Proyek ini menggunakan konfigurasi di `vercel.json`:

- **Build Command:** `pnpm --filter @nodus/shared build && pnpm --filter @nodus/web build`
- **Output Directory:** `apps/web/dist`
- **Serverless Function:** `api/index.ts` (`maxDuration: 60` detik)
- **Cron Harian:** `GET /api/internal/cleanup-uploads` (`0 3 * * *` UTC)

### Pemisahan Environment Variables: Production vs Preview

Di **Vercel → Project Settings → Environment Variables**, pisahkan variabel berdasarkan target environment:

#### A. Hanya untuk **Production** (JANGAN centang Preview)

Variabel sensitif berikut **hanya** diaktifkan untuk **Production**:

- `DATABASE_URL` (Transaction Pooler port `6543`)
- `SUPABASE_SERVICE_ROLE_KEY`
- `CRON_SECRET` (nilai acak kuat, mis. hasil `openssl rand -hex 32`)
- `LLM_API_KEY` (dan `LLM_FALLBACK_API_KEY` bila ada)

#### B. Production (dan Preview bila ingin pengujian terbatas)

- `APP_MODE=hosted`
- `LLM_MODE=live`
- `LLM_BASE_URL`, `LLM_MODEL_MAP`, `LLM_MODEL_QUIZ`, `LLM_MODEL_FALLBACK`
- `SUPABASE_URL`, `SUPABASE_ANON_KEY`
- `CORS_ORIGIN`:
  - **Boleh dikosongkan** karena frontend dan API berada pada origin yang sama (_same-origin_).
  - Jika diisi, harus berupa daftar eksak origin HTTPS yang dipisah koma (mis. `https://nodus.example.com,https://www.nodus.example.com`). Wildcard (`*`) dan origin non-HTTPS ditolak saat server start.
- `QUOTA_TIMEZONE=Asia/Jakarta`
- `HOSTED_MAX_UPLOAD_BYTES=4000000` (untuk jalur unggah server fallback; unggah utama memakai _signed upload URL_ langsung ke Storage)
- `MAX_CHUNKS_PER_DOCUMENT=20`, `MAX_LLM_CALLS_PER_DOCUMENT=40`, `PROCESSING_LOCK_TTL_SECONDS=60`

> **Keamanan Preview Deployment:** Aktifkan **Vercel Deployment Protection** (mis. Vercel Authentication) untuk Preview Deployments bila tersedia pada paket Vercel Anda, agar URL preview tidak terbuka untuk publik.

---

## 3. Konfigurasi Google OAuth untuk Domain Production

1. Di **Supabase Dashboard → Authentication → URL Configuration**:
   - **Site URL:** isi dengan domain production utama Anda (mis. `https://nodus.example.com`).
   - **Redirect URLs:** tambahkan URL eksak callback login:
     - `https://nodus.example.com/login`
     - `http://localhost:5173/login` (untuk pengujian lokal jika diperlukan)
   - Hindari wildcard terlalu longgar seperti `https://*.vercel.app/**`.
2. Di **Google Cloud Console → APIs & Services → Credentials**:
   - Pastikan **Authorized JavaScript origins** dan **Authorized redirect URIs** memuat callback Supabase (`https://<project-ref>.supabase.co/auth/v1/callback`).

---

## 4. Verifikasi Pasca-Deploy (Production)

1. Buka `https://<domain-production>/health` dan pastikan mengembalikan status `200` (`ok`).
2. Buka `https://<domain-production>/api/auth/config` dan pastikan hanya mengembalikan `mode`, `supabaseUrl`, dan `supabaseAnonKey` (tanpa secret server).
3. Buka `https://<domain-production>/login`:
   - Uji login dengan email **yang ada di allowlist** (`role=admin` maupun `user`): harus berhasil masuk ke daftar sesi.
   - Uji login dengan email **di luar allowlist**: harus ditolak oleh server dengan pesan yang jelas.
4. Uji unggah dokumen kecil dan pembuatan kuis untuk memastikan Storage privat, _chunk stepping_, dan kuota harian berjalan normal.

---

## 5. Pengaman Biaya & Pemantauan Error

1. **Hard Budget Limit di Dasbor Penyedia API LLM**
   - Sebelum membuka akses ke pengguna, aktifkan **Hard Budget Limit** (batas pengeluaran bulanan maksimum) serta **Usage Email Alerts** (mis. pada 50%, 80%, dan 100%) di dasbor penyedia API LLM Anda.
   - Rate limiter aplikasi (`RATE_LIMIT_API_MAX=120`, `RATE_LIMIT_HEAVY_MAX=20` per menit per user) berfungsi sebagai peredam lonjakan per instance serverless, sedangkan kuota harian atomik di Postgres (`allowlist` + `usage_log`) dan _hard budget limit_ di penyedia API merupakan pengaman biaya utama.
2. **Pemantauan Error Log**
   - Error server yang tidak tertangani dicatat dalam format JSON satu baris (`request_id`, `method`, `path`, `user_id`, `error_name`, `message` yang sudah disanitasi dari token/URI DB) di Vercel Runtime Logs, sedangkan klien hanya menerima pesan generik beserta `request_id`.
