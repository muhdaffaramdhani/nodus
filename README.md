# Nodus

> **English Summary:** Nodus is an open-source web application that turns study documents (PDF, DOCX, PPTX, TXT, and images) into a single cumulative concept map you can enrich with additional files, edit manually with undo/redo, export to PNG/SVG/JSON, and practice with node-linked quizzes. Currently runs in self-hosted `local` mode.

Aplikasi web open-source untuk mengubah dokumen belajar (PDF, DOCX, PPTX, TXT, dan gambar) menjadi **satu peta konsep yang dapat terus diperkaya** dengan dokumen baru, dilengkapi kuis interaktif yang terhubung langsung ke simpul peta.

<!--
## Tangkapan Layar

Tambahkan tangkapan layar aplikasi ke folder `docs/screenshots/` lalu aktifkan blok ini:
![Workspace Nodus](docs/screenshots/workspace.png)
![Kuis dan Sorotan Peta](docs/screenshots/quiz.png)
-->

## Fitur Saat Ini (Mode `local`)

- **Ekstraksi Dokumen Multi-Format:** Mendukung PDF (dirender per halaman untuk model vision), DOCX, PPTX (beserta catatan pembicara), TXT, dan gambar (PNG/JPEG/WebP) dengan validasi _magic bytes_.
- **Peta Konsep Bertahap (Merge):** Dokumen pertama membentuk peta awal; dokumen berikutnya menghasilkan draf penggabungan (`add_node`, `add_link`, `extend_detail`, `merge_into`) dengan pratinjau diff dan proteksi otomatis terhadap simpul yang sudah diedit pengguna (`edited_by_user`).
- **Hapus Dokumen Aman:** Menghapus dokumen beserta simpul yang hanya bersumber dari dokumen tersebut dengan pratinjau dampak sebelum eksekusi, sambil mempertahankan simpul gabungan dan simpul hasil edit pengguna.
- **Kuis Terhubung ke Simpul:** Pembuatan soal pilihan ganda dan benar/salah berdasarkan isi simpul (seluruh peta atau cabang tertentu), umpan balik langsung dengan penjelasan, penyorotan simpul yang salah di peta, dan _"Ulangi soal yang salah"_.
- **Editor Peta & Undo/Redo:** Tambah simpul anak/saudara, ubah nama dan detail, pindah posisi (_drag-and-drop_), tata ulang otomatis, tambah/hapus hubungan lintas-cabang, serta _undo/redo_ yang tersinkron ke database.
- **Ekspor & Impor:** Ekspor peta ke **PNG**, **SVG**, dan **JSON**, serta impor berkas JSON Nodus untuk membuat sesi baru.

## Prasyarat

- **Node.js** `>= 22` LTS
- **pnpm** `>= 12`

## Instalasi & Menjalankan Secara Lokal

1. **Kloning repositori dan pasang dependensi:**

   ```bash
   git clone https://github.com/muhdaffaramdhani/nodus.git
   cd nodus
   pnpm install
   ```

2. **Salin dan isi konfigurasi lingkungan:**

   ```bash
   cp .env.example .env
   ```

   - Untuk mencoba alur aplikasi tanpa biaya API, biarkan `LLM_MODE=mock`.
   - Untuk memakai model LLM nyata, ubah `LLM_MODE=live` serta isi `LLM_BASE_URL`, `LLM_API_KEY`, dan nama model.

3. **Jalankan server pengembangan (frontend + backend):**

   ```bash
   pnpm dev
   ```

   - Aplikasi web berjalan di `http://localhost:5173`
   - API server berjalan di `http://127.0.0.1:3001`
   - Pada `APP_MODE=local`, database Postgres lokal (PGlite) diinisialisasi dan dimigrasikan otomatis ke folder `LOCAL_DATA_DIR` (`./data`).

## Konfigurasi `.env`

Seluruh variabel di bawah ini sesuai dengan [.env.example](.env.example). Jangan pernah membagikan atau meng-commit berkas `.env` maupun nilai `LLM_API_KEY`.

| Variabel                      | Default / Contoh            | Keterangan                                                                            |
| ----------------------------- | --------------------------- | ------------------------------------------------------------------------------------- |
| `APP_MODE`                    | `local`                     | Mode aplikasi yang tersedia saat ini adalah `local` (self-host tanpa login).          |
| `PORT`                        | `3001`                      | Port HTTP backend server.                                                             |
| `HOST`                        | `127.0.0.1`                 | Host binding backend server.                                                          |
| `LLM_MODE`                    | `mock`                      | `mock` untuk respons tiruan lokal tanpa API key, `live` untuk memanggil penyedia LLM. |
| `LLM_BASE_URL`                | `https://api.openai.com/v1` | Base URL endpoint OpenAI-compatible (`/chat/completions`).                            |
| `LLM_API_KEY`                 | _(kosong)_                  | API key penyedia LLM (hanya dipakai di backend, wajib diisi bila `LLM_MODE=live`).    |
| `LLM_TIMEOUT_MS`              | `30000`                     | Batas waktu tunggu permintaan LLM (ms).                                               |
| `LLM_RESPONSE_FORMAT`         | `json_schema`               | Format respons terstruktur (`json_schema`, `json_object`, atau `none`).               |
| `LLM_MAX_TOKENS`              | `8192`                      | Batas maksimum token keluaran per panggilan LLM.                                      |
| `LLM_MODEL`                   | _(kosong)_                  | Nama model bawaan jika variabel per fungsi dikosongkan.                               |
| `LLM_FALLBACK_MODEL`          | _(kosong)_                  | Model cadangan bawaan saat terjadi error jaringan, timeout, `429`, atau `5xx`.        |
| `MODEL_EXTRACT`               | _(kosong)_                  | Model khusus ekstraksi dokumen pertama (override `LLM_MODEL`).                        |
| `MODEL_EXTRACT_FALLBACK`      | _(kosong)_                  | Model cadangan untuk ekstraksi dokumen pertama.                                       |
| `MODEL_MERGE`                 | _(kosong)_                  | Model khusus penggabungan dokumen lanjutan.                                           |
| `MODEL_MERGE_FALLBACK`        | _(kosong)_                  | Model cadangan untuk penggabungan dokumen.                                            |
| `MODEL_QUIZ`                  | _(kosong)_                  | Model khusus pembuatan soal kuis.                                                     |
| `MODEL_QUIZ_FALLBACK`         | _(kosong)_                  | Model cadangan untuk pembuatan soal kuis.                                             |
| `MODEL_LIGHT`                 | _(kosong)_                  | Model ringan untuk tugas ringkas (cadangan: `MODEL_LIGHT_FALLBACK`).                  |
| `MODEL_LIGHT_FALLBACK`        | _(kosong)_                  | Model cadangan untuk `MODEL_LIGHT`.                                                   |
| `LOCAL_DATA_DIR`              | `./data`                    | Direktori penyimpanan database PGlite dan berkas unggahan lokal.                      |
| `MAX_UPLOAD_BYTES`            | `20971520`                  | Batas ukuran berkas unggahan dalam byte (default 20 MB).                              |
| `MAX_UPLOAD_PAGES`            | `100`                       | Batas jumlah halaman/slide per dokumen.                                               |
| `CHUNK_TARGET_CHARS`          | `12000`                     | Target panjang karakter per potongan teks dokumen.                                    |
| `CHARS_PER_PAGE`              | `2000`                      | Perkiraan jumlah karakter per halaman untuk berkas TXT/DOCX.                          |
| `MAX_DOCX_UNCOMPRESSED_BYTES` | `52428800`                  | Batas ukuran dekompresi DOCX/PPTX (pelindung zip bomb, 50 MB).                        |
| `MAX_IMAGE_DIMENSION`         | `4096`                      | Batas dimensi sisi maksimum gambar (px).                                              |
| `PDF_RENDER_SCALE`            | `1.5`                       | Skala render halaman PDF ke gambar PNG.                                               |
| `PDF_MAX_RENDER_PIXELS`       | `2400000`                   | Batas maksimum piksel per halaman PDF hasil render.                                   |
| `DATABASE_URL`                | _(kosong)_                  | Disiapkan untuk mode `hosted` (Postgres eksternal).                                   |
| `SUPABASE_URL`                | _(kosong)_                  | Disiapkan untuk mode `hosted` (Supabase project URL).                                 |
| `SUPABASE_ANON_KEY`           | _(kosong)_                  | Disiapkan untuk mode `hosted` (Supabase anon key).                                    |
| `SUPABASE_SERVICE_ROLE_KEY`   | _(kosong)_                  | Disiapkan untuk mode `hosted` (Supabase service role key).                            |
| `SUPABASE_STORAGE_BUCKET`     | `documents`                 | Nama bucket penyimpanan untuk mode `hosted`.                                          |
| `ADMIN_EMAILS`                | _(kosong)_                  | Daftar email admin awal untuk mode `hosted`.                                          |
| `CORS_ORIGIN`                 | `http://localhost:5173`     | Origin frontend yang diizinkan untuk CORS.                                            |

## Privasi & Keterbatasan

- **Privasi Data:** Pada mode `local`, seluruh basis data dan berkas unggahan disimpan di komputer Anda (`LOCAL_DATA_DIR`). Isi dokumen hanya dikirim ke penyedia LLM yang Anda konfigurasikan di `LLM_BASE_URL` saat `LLM_MODE=live`.
- **Hasil AI Bersifat Draf:** Peta konsep, penggabungan dokumen, dan soal kuis yang dihasilkan model AI harus selalu ditinjau kembali. Simpul yang Anda edit manual akan dilindungi dari penimpaan otomatis saat penggabungan dokumen baru.
- **Keterbatasan:** PDF hasil pindaian (_scan_) dan berkas gambar membutuhkan model yang mendukung input visual (_vision_). Berkas melebihi batas ukuran (`MAX_UPLOAD_BYTES`) atau batas halaman (`MAX_UPLOAD_PAGES`) akan ditolak.

## Skrip Pengembangan

```bash
pnpm lint          # Jalankan ESLint
pnpm typecheck     # Cek tipe TypeScript di semua workspace
pnpm test          # Jalankan unit dan integration test dengan Vitest
pnpm format:check  # Cek format Prettier
pnpm build         # Build produksi (web & server)
```

## Struktur Proyek

```text
apps/
  web/       # Frontend React + Vite + TypeScript + Tailwind CSS
  server/    # Backend Node.js + Hono + TypeScript + Drizzle ORM
packages/
  shared/    # Skema Zod dan tipe bersama
```

## Rencana Pengembangan

Fitur berikut direncanakan pada tahap selanjutnya dan **belum** tersedia di rilis saat ini:

- Mode `hosted` dengan login Google OAuth, allowlist pengguna, kuota pemakaian, serta deployment Vercel + Supabase.
- Paket Docker untuk self-host satu perintah.
- Ekspor PDF/Markdown serta impor Markdown.

## Lisensi

[MIT](LICENSE) © 2026 muhdaffaramdhani
