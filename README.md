# Nodus

Aplikasi web open-source untuk mengubah dokumen (PDF, DOCX, PPTX, TXT, gambar) menjadi satu mind map yang dapat terus diperkaya dengan dokumen baru, dilengkapi kuis yang terhubung langsung ke simpul peta.

## Prasyarat

- Node.js >= 22 LTS
- pnpm

## Struktur Proyek

```text
apps/
  web/       # Frontend React + Vite + TypeScript + Tailwind
  server/    # Backend Node.js + TypeScript
packages/
  shared/    # Skema Zod dan tipe bersama
```

## Memulai

```bash
pnpm install
cp .env.example .env
```

## Skrip Pengembangan

```bash
pnpm lint          # Jalankan ESLint
pnpm typecheck     # Cek tipe TypeScript di semua workspace
pnpm test          # Jalankan unit test dengan Vitest
pnpm format:check  # Cek format Prettier
```

## Lisensi

[MIT](LICENSE)
