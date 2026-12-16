import type { SessionAttemptSummary } from '@nodus/shared';

export type ScoreTier = 'high' | 'medium' | 'low';

export interface ScoreBadgeMeta {
  tier: ScoreTier;
  label: string;
}

/**
 * Menentukan kategori dan label teks skor agar tidak hanya dibedakan dengan warna.
 */
export function getScoreBadgeMeta(score: number): ScoreBadgeMeta {
  if (score >= 80) {
    return { tier: 'high', label: 'Baik' };
  }
  if (score >= 60) {
    return { tier: 'medium', label: 'Cukup' };
  }
  return { tier: 'low', label: 'Perlu latihan' };
}

/**
 * Memformat stempel waktu ISO menjadi tanggal Bahasa Indonesia sesuai zona waktu lokal pengguna.
 */
export function formatAttemptDate(isoTimestamp: string, timeZone?: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) {
    return '-';
  }

  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...(timeZone ? { timeZone } : {}),
  }).format(date);
}

/**
 * Menyusun ringkasan jumlah soal dijawab dan jumlah jawaban benar sebagai teks biasa.
 */
export function formatAttemptSummaryText(
  item: Pick<SessionAttemptSummary, 'answered_count' | 'total_count' | 'correct_count'>,
): string {
  return `Dijawab ${item.answered_count} dari ${item.total_count} soal \u2022 ${item.correct_count} benar`;
}
