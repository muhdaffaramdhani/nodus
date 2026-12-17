import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, listSessions, parseRetryAfterSeconds, processDocumentStep } from '../api';

describe('Frontend 429 Retry-After handling (Task 6.8)', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it('parseRetryAfterSeconds mem-parse angka valid dan mengabaikan nilai buruk', () => {
    expect(parseRetryAfterSeconds('3')).toBe(3);
    expect(parseRetryAfterSeconds('120')).toBe(60);
    expect(parseRetryAfterSeconds('0')).toBeUndefined();
    expect(parseRetryAfterSeconds('abc')).toBeUndefined();
    expect(parseRetryAfterSeconds(null)).toBeUndefined();
  });

  it('requestJson menunggu Retry-After saat 429 lalu melanjutkan permintaan', async () => {
    let calls = 0;
    globalThis.fetch = vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ error: 'Terlalu banyak permintaan' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '1' },
        });
      }
      return new Response(JSON.stringify({ sessions: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const sessions = await listSessions();
    expect(sessions).toEqual([]);
    expect(calls).toBe(2);
  });

  it('processDocumentStep melempar ApiError(429) dengan retryAfterSeconds agar loop chunk dapat menjeda tanpa kehilangan progres', async () => {
    globalThis.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ error: 'Terlalu banyak permintaan' }), {
        status: 429,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '2' },
      });
    }) as typeof fetch;

    await expect(processDocumentStep('s1', 'd1', 0)).rejects.toMatchObject({
      name: 'ApiError',
      status: 429,
      retryAfterSeconds: 2,
    } satisfies Partial<ApiError>);
  });
});
