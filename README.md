# Nodus

> **English Summary:** Nodus is an open-source web application that turns study documents (PDF, DOCX, PPTX, TXT, and images) into a single cumulative concept map you can enrich with additional files, edit manually with undo/redo, export to PNG/SVG/Markdown/JSON, and practice with node-linked quizzes and flashcards. Supports both **Self-Host (`local`)** via Node.js or Docker, and **Hosted (`hosted`)** via Vercel + Supabase.

Aplikasi web open-source untuk mengubah dokumen belajar (PDF, DOCX, PPTX, TXT, dan gambar) menjadi **satu peta konsep yang dapat terus diperkaya** dengan dokumen baru, dilengkapi kuis interaktif dan flashcard yang terhubung langsung ke simpul peta.

<!--
## Tangkapan Layar

Tambahkan tangkapan layar aplikasi ke folder `docs/screenshots/` lalu aktifkan blok ini:
![Workspace Nodus](docs/screenshots/workspace.png)
![Kuis dan Sorotan Peta](docs/screenshots/quiz.png)
-->

## Fitur Utama

- **Ekstraksi Dokumen Multi-Format:** Mendukung PDF (dirender per batch halaman untuk model vision), DOCX, PPTX (beserta catatan pembicara), TXT, dan gambar (PNG/JPEG/WebP) dengan validasi _magic bytes_.
- **Peta Konsep Bertahap (Merge):** Dokumen pertama membentuk peta awal; dokumen berikutnya menghasilkan draf penggabungan (`add_node`, `add_link`, `extend_detail`, `merge_into`) dengan pratinjau diff dan proteksi otomatis terhadap simpul yang sudah diedit pengguna (`edited_by_user`).
- **Hapus Dokumen Aman:** Menghapus dokumen beserta simpul yang hanya bersumber dari dokumen tersebut dengan pratinjau dampak sebelum eksekusi, sambil mempertahankan simpul gabungan dan simpul hasil edit pengguna.
- **Kuis, Riwayat Skor, & Flashcard:** Pembuatan soal pilihan ganda dan benar/salah berdasarkan isi simpul, umpan balik langsung dengan penjelasan, penyorotan simpul salah di peta, _"Ulangi soal yang salah"_, riwayat skor per sesi, dan mode flashcard dari simpul peta.
- **Editor Peta & Undo/Redo:** Tambah simpul anak/saudara, ubah nama dan detail, pindah posisi (_drag-and-drop_), tata ulang otomatis, tambah/hapus hubungan lintas-cabang, serta _undo/redo_ yang tersinkron ke database.
- **Ekspor & Impor:** Ekspor peta ke **PNG**, **SVG**, **Markdown**, dan **JSON**, serta impor berkas JSON Nodus untuk membuat sesi baru.

---

## Dua Jalur Menjalankan Nodus

### Jalur 1 — Self-Host (Mode `local`)

Cocok untuk penggunaan pribadi di komputer Anda tanpa login, dengan database PGlite dan penyimpanan berkas lokal di `./data`.

> **Peringatan Keamanan Penting (Mode `local`):**
> Mode `local` **tidak memiliki autentikasi/login**. Jangan mengekspos port aplikasi ke jaringan lokal publik atau internet. Jika terekspos, siapa pun yang mengakses URL tersebut dapat membaca seluruh dokumen/peta Anda serta menghabiskan kuota/saldo API LLM yang terpasang di `.env`. Konfigurasi Docker bawaan mengikat port host ke `127.0.0.1` saja.

#### Opsi A: Menjalankan dengan Docker Compose (Disarankan untuk Self-Host)

1. **Siapkan berkas `.env` dari contoh mode `local`:**

   ```bash
   cp .env.local.example .env
   ```

   - Untuk mencoba alur aplikasi tanpa biaya API, biarkan `LLM_MODE=mock`.
   - Untuk memakai model LLM nyata, ubah `LLM_MODE=live` serta isi `LLM_BASE_URL`, `LLM_API_KEY`, dan nama model.

2. **Bangun dan jalankan container:**

   ```bash
   docker compose up --build -d
   ```

   - Aplikasi web & API berjalan di `http://127.0.0.1:3001` (terikat hanya pada `127.0.0.1`).
   - Data database dan unggahan disimpan pada named volume Docker `nodus_data` (`/app/data` di dalam container).

3. **Mengelola dan mencadangkan volume data Docker:**

   ```bash
   # Melihat status dan log container
   docker compose logs -f

   # Backup volume nodus_data ke berkas arsip lokal
   docker run --rm -v nodus_data:/data -v "$(pwd)":/backup alpine tar czf /backup/nodus-data-backup.tar.gz -C /data .

   # Menghentikan container tanpa menghapus data
   docker compose down

   # Menghentikan dan MENGHAPUS permanen seluruh data di volume nodus_data
   docker compose down -v
   ```

#### Opsi B: Menjalankan Langsung dengan Node.js (Pengembangan)

Prasyarat: **Node.js** `>= 22` LTS dan **pnpm** `>= 12`.

1. **Kloning repositori dan pasang dependensi:**

   ```bash
   git clone https://github.com/muhdaffaramdhani/nodus.git
   cd nodus
   pnpm install
   ```

2. **Salin dan isi konfigurasi `.env`:**

   ```bash
   cp .env.local.example .env
   ```

3. **Jalankan server pengembangan (frontend + backend):**

   ```bash
   pnpm dev
   ```

   - Aplikasi web berjalan di `http://localhost:5173`
   - API server berjalan di `http://127.0.0.1:3001`

---

### Jalur 2 — Hosted / Live (Vercel + Supabase)

Cocok untuk kelas/tim dengan **Google OAuth**, **allowlist email** + dashboard admin, **kuota harian per akun**, **bucket privat Supabase Storage** (_direct upload_ via _signed upload URL_), **pemrosesan dokumen per-chunk** di serverless, dan **rate limiter**.

- Contoh konfigurasi lengkap tersedia di [.env.hosted.example](.env.hosted.example).
- Panduan lengkap deployment, migrasi manual (`db:migrate`), seed admin awal (`db:seed-admin`), pemisahan environment **Production vs Preview**, CORS, Google OAuth, dan _Hard Budget Limit_ tersedia di [docs/DEPLOY_VERCEL.md](docs/DEPLOY_VERCEL.md).

---

## Konfigurasi `.env`

Tersedia tiga berkas contoh yang dapat disalin sesuai kebutuhan:

- [.env.example](.env.example): daftar lengkap seluruh variabel lingkungan.
- [.env.local.example](.env.local.example): templat ringkas untuk mode `local` (self-host).
- [.env.hosted.example](.env.hosted.example): templat untuk mode `hosted` (Vercel + Supabase).

Jangan pernah membagikan atau meng-commit berkas `.env` maupun nilai `LLM_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, atau `CRON_SECRET`.

| Variabel                              | Default / Contoh            | Keterangan                                                                                                    |
| ------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `APP_MODE`                            | `local`                     | `local` (self-host tanpa login) atau `hosted` (Google OAuth + allowlist + kuota).                             |
| `PORT`                                | `3001`                      | Port HTTP server backend.                                                                                     |
| `HOST`                                | `127.0.0.1`                 | Host binding server (`127.0.0.1` lokal; `0.0.0.0` di dalam container Docker).                                 |
| `CORS_ORIGIN`                         | `http://localhost:5173`     | Daftar origin yang diizinkan (di `hosted`: daftar HTTPS eksak dipisah koma, atau kosong untuk _same-origin_). |
| `LLM_MODE`                            | `mock`                      | `mock` untuk respons tiruan lokal tanpa API key, `live` untuk memanggil penyedia LLM.                         |
| `LLM_BASE_URL`                        | `https://api.openai.com/v1` | Base URL endpoint OpenAI-compatible (`/chat/completions`).                                                    |
| `LLM_API_KEY`                         | _(kosong)_                  | API key penyedia LLM (backend only; di Vercel hanya untuk **Production**).                                    |
| `LLM_TIMEOUT_MS`                      | `30000`                     | Batas waktu tunggu permintaan LLM (ms).                                                                       |
| `LLM_RESPONSE_FORMAT`                 | `json_schema`               | Format respons terstruktur (`json_schema`, `json_object`, atau `none`).                                       |
| `LLM_MAX_TOKENS`                      | `8192`                      | Batas maksimum token keluaran per panggilan LLM.                                                              |
| `LLM_MODEL` / `LLM_FALLBACK_MODEL`    | _(kosong)_                  | Model bawaan dan model cadangan saat error jaringan, timeout, `429`, atau `5xx`.                              |
| `MODEL_*` / `MODEL_*_FALLBACK`        | _(kosong)_                  | Override model per fungsi (`EXTRACT`, `MERGE`, `QUIZ`, `LIGHT`).                                              |
| `LOCAL_DATA_DIR`                      | `./data`                    | Direktori database PGlite dan berkas unggahan mode `local`.                                                   |
| `WEB_DIST_DIR`                        | _(kosong)_                  | Direktori aset statis frontend (diisi otomatis di container Docker).                                          |
| `MAX_UPLOAD_BYTES`                    | `20971520`                  | Batas ukuran berkas unggahan mode `local` dalam byte (20 MB).                                                 |
| `HOSTED_MAX_UPLOAD_BYTES`             | `4000000`                   | Batas unggahan jalur fallback server mode `hosted` (di bawah batas 4,5 MB Vercel).                            |
| `MAX_UPLOAD_PAGES`                    | `100`                       | Batas jumlah halaman/slide per dokumen.                                                                       |
| `CHUNK_TARGET_CHARS`                  | `12000`                     | Target panjang karakter per potongan teks dokumen.                                                            |
| `CHARS_PER_PAGE`                      | `2000`                      | Perkiraan jumlah karakter per halaman untuk berkas TXT/DOCX.                                                  |
| `MAX_DOCX_UNCOMPRESSED_BYTES`         | `52428800`                  | Batas ukuran dekompresi DOCX/PPTX (50 MB).                                                                    |
| `MAX_IMAGE_DIMENSION`                 | `4096`                      | Batas dimensi sisi maksimum gambar (px).                                                                      |
| `PDF_RENDER_SCALE`                    | `1.5`                       | Skala render halaman PDF ke gambar PNG.                                                                       |
| `PDF_MAX_RENDER_PIXELS`               | `2400000`                   | Batas maksimum piksel per halaman PDF hasil render.                                                           |
| `MAX_CHUNKS_PER_DOCUMENT`             | `20`                        | Batas maksimal chunk per dokumen.                                                                             |
| `MAX_LLM_CALLS_PER_DOCUMENT`          | `40`                        | Batas maksimal panggilan LLM (termasuk retry) per dokumen.                                                    |
| `PROCESSING_LOCK_TTL_SECONDS`         | `60`                        | Masa berlaku _lease lock_ pemrosesan chunk (detik).                                                           |
| `RATE_LIMIT_ENABLED`                  | `true`                      | Aktifkan rate limiter per user/IP (`true` / `false`).                                                         |
| `RATE_LIMIT_WINDOW_SECONDS`           | `60`                        | Jendela waktu rate limiter (detik).                                                                           |
| `RATE_LIMIT_API_MAX`                  | `120`                       | Batas permintaan umum per jendela waktu.                                                                      |
| `RATE_LIMIT_HEAVY_MAX`                | `20`                        | Batas permintaan endpoint berat/AI per jendela waktu.                                                         |
| `DATABASE_URL`                        | _(kosong)_                  | Connection string Postgres Supabase (mode `hosted`; di Vercel hanya **Production**).                          |
| `SUPABASE_URL`                        | _(kosong)_                  | URL proyek Supabase (mode `hosted`).                                                                          |
| `SUPABASE_ANON_KEY`                   | _(kosong)_                  | Anon/Publishable key Supabase (mode `hosted`).                                                                |
| `SUPABASE_SERVICE_ROLE_KEY`           | _(kosong)_                  | Service role key Supabase (mode `hosted`; di Vercel hanya **Production**).                                    |
| `SUPABASE_STORAGE_BUCKET`             | `documents`                 | Nama bucket privat Storage Supabase.                                                                          |
| `SUPABASE_SIGNED_URL_EXPIRES_SECONDS` | `60`                        | Masa berlaku _signed URL_ (detik).                                                                            |
| `PENDING_UPLOAD_TTL_SECONDS`          | `900`                       | Masa berlaku reservasi _direct upload_ (detik).                                                               |
| `CRON_SECRET`                         | _(kosong)_                  | Secret untuk endpoint cron pembersihan (di Vercel hanya **Production**).                                      |
| `ADMIN_EMAILS`                        | _(kosong)_                  | Daftar email admin awal dipisah koma untuk skrip `db:seed-admin`.                                             |
| `QUOTA_TIMEZONE`                      | `Asia/Jakarta`              | Zona waktu IANA untuk reset kuota harian.                                                                     |
| `MAX_DOCUMENT_RETRIES_PER_DAY`        | `3`                         | Batas percobaan ulang dokumen gagal per hari per dokumen.                                                     |

---

## Privasi & Keterbatasan

- **Privasi Data:** Pada mode `local`, seluruh basis data dan berkas unggahan disimpan di komputer Anda (`LOCAL_DATA_DIR`). Isi dokumen hanya dikirim ke penyedia LLM yang Anda konfigurasikan di `LLM_BASE_URL` saat `LLM_MODE=live`.
- **Hasil AI Bersifat Draf:** Peta konsep, penggabungan dokumen, dan soal kuis yang dihasilkan model AI harus selalu ditinjau kembali. Simpul yang Anda edit manual akan dilindungi dari penimpaan otomatis saat penggabungan dokumen baru.
- **Keterbatasan:** PDF hasil pindaian (_scan_) dan berkas gambar membutuhkan model yang mendukung input visual (_vision_). Berkas melebihi batas ukuran atau batas halaman akan ditolak.

## Skrip Pengembangan

```bash
pnpm lint          # Jalankan ESLint
pnpm typecheck     # Cek tipe TypeScript di semua workspace
pnpm test          # Jalankan unit dan integration test dengan Vitest
pnpm format:check  # Cek format Prettier
pnpm --filter @nodus/server build && pnpm --filter @nodus/web build  # Build produksi (server & web)
```

## Struktur Proyek

```text
api/               # Entrypoint serverless Vercel
apps/
  web/             # Frontend React + Vite + TypeScript + Tailwind CSS
  server/          # Backend Node.js + Hono + TypeScript + Drizzle ORM
packages/
  shared/          # Skema Zod dan tipe bersama
docs/              # Dokumentasi publik (panduan deploy, dll.)
```

## Rencana Pengembangan

Fitur lanjutan setelah rilis inti yang dijadwalkan pada tahap berikutnya:

- Perjelas simpul pada peta, impor Markdown, dan ekspor PDF terformat.

## Lisensi

[MIT](LICENSE) © 2026 muhdaffaramdhani
