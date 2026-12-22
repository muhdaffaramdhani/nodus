import { createElement, type ButtonHTMLAttributes } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) =>
    createElement('button', props, children),
}));

import { formatRelativeTimeId, formatSessionDateId, SessionCard } from '../SessionCard';

describe('SessionCard', () => {
  it('memformat tanggal Indonesia dan menangani tanggal tidak valid', () => {
    const formatted = formatSessionDateId('2026-12-17T10:00:00.000Z');
    expect(formatted).toMatch(/17\s+Des\s+2026/);
    expect(formatSessionDateId('invalid-date')).toBe('-');
  });

  it('memformat waktu relatif dalam Bahasa Indonesia', () => {
    const now = new Date('2026-12-17T12:00:00.000Z');
    expect(formatRelativeTimeId('2026-12-17T11:59:45.000Z', now)).toBe('Baru saja');
    expect(formatRelativeTimeId('2026-12-17T10:00:00.000Z', now)).toMatch(/2 jam yang lalu/);
  });

  it('merender tautan kartu yang dapat difokus, metadata nyata, dan tombol menu terpisah', () => {
    const html = renderToStaticMarkup(
      createElement(
        MemoryRouter,
        null,
        createElement(SessionCard, {
          session: {
            id: '11111111-1111-1111-1111-111111111111',
            user_id: 'local',
            title: 'Teori Bahasa dan Automata',
            document_count: 2,
            node_count: 14,
            created_at: '2026-12-17T10:00:00.000Z',
          },
          onRename: vi.fn(),
          onDelete: vi.fn(),
        }),
      ),
    );

    expect(html).toContain('href="/sessions/11111111-1111-1111-1111-111111111111"');
    expect(html).toContain('focus-visible:outline-2');
    expect(html).toContain('after:inset-0');
    expect(html).toContain('aria-label="Menu sesi Teori Bahasa dan Automata"');
    expect(html).toContain('min-h-8 min-w-8');
    expect(html).toContain('2 dokumen');
    expect(html).toContain('14 simpul');
  });
});
