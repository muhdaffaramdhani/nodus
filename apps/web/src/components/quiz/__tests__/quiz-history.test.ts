import { describe, expect, it } from 'vitest';
import {
  formatAttemptDate,
  formatAttemptSummaryText,
  getScoreBadgeMeta,
} from '../quiz-history-utils';

describe('quiz-history-utils', () => {
  it('menentukan label kategori skor untuk aksesibilitas non-warna', () => {
    expect(getScoreBadgeMeta(100)).toEqual({ tier: 'high', label: 'Baik' });
    expect(getScoreBadgeMeta(80)).toEqual({ tier: 'high', label: 'Baik' });
    expect(getScoreBadgeMeta(79)).toEqual({ tier: 'medium', label: 'Cukup' });
    expect(getScoreBadgeMeta(60)).toEqual({ tier: 'medium', label: 'Cukup' });
    expect(getScoreBadgeMeta(59)).toEqual({ tier: 'low', label: 'Perlu latihan' });
    expect(getScoreBadgeMeta(0)).toEqual({ tier: 'low', label: 'Perlu latihan' });
  });

  it('memformat tanggal dalam Bahasa Indonesia sesuai zona waktu dan menangani input tidak valid', () => {
    const formatted = formatAttemptDate('2026-12-16T13:15:00.000Z', 'Asia/Jakarta');
    expect(formatted).toContain('2026');
    expect(formatted).toContain('20');
    expect(formatted).toContain('15');
    expect(formatAttemptDate('bukan-tanggal')).toBe('-');
  });

  it('menyusun ringkasan dijawab X dari Y dan jumlah benar', () => {
    expect(
      formatAttemptSummaryText({
        answered_count: 8,
        total_count: 10,
        correct_count: 7,
      }),
    ).toBe('Dijawab 8 dari 10 soal \u2022 7 benar');
  });
});
