import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentItem } from '@/lib/api';
import {
  BASE_POLL_INTERVAL_MS,
  createSessionPoller,
  hasPendingDocuments,
} from '../useSessionPolling';

function makeDoc(id: string, status: DocumentItem['status']): DocumentItem {
  return {
    id,
    session_id: 'sess-1',
    user_id: 'user-1',
    file_name: `${id}.pdf`,
    file_type: 'pdf',
    order_no: 1,
    page_count: 3,
    storage_path: `sess-1/${id}.pdf`,
    status,
    error_message: null,
    created_at: '2026-01-01T00:00:00Z',
  };
}

function createDeferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

describe('useSessionPolling / createSessionPoller', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('mendeteksi status dokumen yang masih diproses (uploaded/processing)', () => {
    expect(hasPendingDocuments([makeDoc('d1', 'uploaded')])).toBe(true);
    expect(hasPendingDocuments([makeDoc('d1', 'processing')])).toBe(true);
    expect(hasPendingDocuments([makeDoc('d1', 'ready')])).toBe(false);
    expect(hasPendingDocuments([makeDoc('d1', 'failed')])).toBe(false);
  });

  it('berhenti otomatis saat dokumen menjadi ready dan memanggil onBecameReady sekali', async () => {
    let callCount = 0;
    const onDocuments = vi.fn();
    const onBecameReady = vi.fn();

    const poller = createSessionPoller({
      sessionId: 'sess-1',
      fetchDocuments: async () => {
        callCount += 1;
        return callCount === 1 ? [makeDoc('d1', 'processing')] : [makeDoc('d1', 'ready')];
      },
      onDocuments,
      onBecameReady,
    });

    poller.start();

    await vi.advanceTimersByTimeAsync(BASE_POLL_INTERVAL_MS);
    expect(callCount).toBe(1);
    expect(onBecameReady).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(BASE_POLL_INTERVAL_MS);
    expect(callCount).toBe(2);
    expect(onBecameReady).toHaveBeenCalledTimes(1);

    // Setelah ready, polling berhenti dan tidak memanggil fetchDocuments lagi
    await vi.advanceTimersByTimeAsync(BASE_POLL_INTERVAL_MS * 3);
    expect(callCount).toBe(2);
  });

  it('tidak menumpuk request saat fetchDocuments sebelumnya masih berlangsung', async () => {
    const deferred = createDeferred<DocumentItem[]>();
    const fetchDocuments = vi.fn(() => deferred.promise);

    const poller = createSessionPoller({
      sessionId: 'sess-1',
      fetchDocuments,
      onDocuments: vi.fn(),
      onBecameReady: vi.fn(),
    });

    poller.start();
    await vi.advanceTimersByTimeAsync(BASE_POLL_INTERVAL_MS);
    expect(fetchDocuments).toHaveBeenCalledTimes(1);

    // Waktu berlalu lagi saat request pertama masih pending -> tidak boleh kirim request kedua
    await vi.advanceTimersByTimeAsync(BASE_POLL_INTERVAL_MS * 3);
    expect(fetchDocuments).toHaveBeenCalledTimes(1);

    // Selesaikan request pertama -> timer berikutnya dijadwalkan normal
    deferred.resolve([makeDoc('d1', 'processing')]);
    await Promise.resolve();
    await vi.advanceTimersByTimeAsync(BASE_POLL_INTERVAL_MS);
    expect(fetchDocuments).toHaveBeenCalledTimes(2);
    poller.stop();
  });

  it('mengabaikan respons usang ketika poller dihentikan (ganti sesi / unmount)', async () => {
    const deferred = createDeferred<DocumentItem[]>();
    const onDocuments = vi.fn();
    const onBecameReady = vi.fn();

    const poller = createSessionPoller({
      sessionId: 'sess-lama',
      fetchDocuments: () => deferred.promise,
      onDocuments,
      onBecameReady,
    });

    poller.start();
    await vi.advanceTimersByTimeAsync(BASE_POLL_INTERVAL_MS);

    // Simulasikan pindah sesi sebelum respons tiba
    poller.stop();
    deferred.resolve([makeDoc('d1', 'ready')]);
    await Promise.resolve();

    expect(onDocuments).not.toHaveBeenCalled();
    expect(onBecameReady).not.toHaveBeenCalled();
  });

  it('berhenti saat tab tersembunyi dan menerapkan backoff saat request gagal', async () => {
    let hidden = false;
    const fetchDocuments = vi.fn(async () => {
      throw new Error('Network error');
    });
    const onStatusChange = vi.fn();

    const poller = createSessionPoller({
      sessionId: 'sess-1',
      fetchDocuments,
      onDocuments: vi.fn(),
      onBecameReady: vi.fn(),
      onStatusChange,
      isHidden: () => hidden,
    });

    poller.start();
    // Gagal pertama pada 3000ms -> backoff menjadi 6000ms
    await vi.advanceTimersByTimeAsync(BASE_POLL_INTERVAL_MS);
    expect(fetchDocuments).toHaveBeenCalledTimes(1);
    expect(onStatusChange).toHaveBeenLastCalledWith({ isOffline: false, error: 'Network error' });

    // Sebelum 6000ms tidak memanggil lagi
    await vi.advanceTimersByTimeAsync(BASE_POLL_INTERVAL_MS);
    expect(fetchDocuments).toHaveBeenCalledTimes(1);

    // Pada 6000ms memanggil lagi (total 2x)
    await vi.advanceTimersByTimeAsync(BASE_POLL_INTERVAL_MS);
    expect(fetchDocuments).toHaveBeenCalledTimes(2);

    // Tab disembunyikan -> tidak ada polling baru
    hidden = true;
    poller.handleVisibilityChange();
    await vi.advanceTimersByTimeAsync(30000);
    expect(fetchDocuments).toHaveBeenCalledTimes(2);

    poller.stop();
  });
});
