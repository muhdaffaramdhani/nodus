import { useEffect, useRef, useState } from 'react';
import type { DocumentItem } from '@/lib/api';

export const BASE_POLL_INTERVAL_MS = 3000;
export const MAX_POLL_BACKOFF_MS = 30000;

export function hasPendingDocuments(documents: readonly Pick<DocumentItem, 'status'>[]): boolean {
  return documents.some((doc) => doc.status === 'uploaded' || doc.status === 'processing');
}

export interface SessionPollerOptions {
  sessionId: string;
  fetchDocuments: (sessionId: string) => Promise<DocumentItem[]>;
  onDocuments: (sessionId: string, docs: DocumentItem[]) => void;
  onBecameReady: (sessionId: string) => void;
  onStatusChange?: (status: { isOffline: boolean; error: string | null }) => void;
  isOnline?: () => boolean;
  isHidden?: () => boolean;
}

export interface SessionPoller {
  start: () => void;
  stop: () => void;
  handleVisibilityChange: () => void;
  handleOnlineChange: () => void;
}

/**
 * Pengendali polling tunggal per sesi:
 * - Hanya menjadwalkan timer berikutnya setelah request sebelumnya selesai (tidak menumpuk).
 * - Berhenti saat tab tersembunyi atau `stop()` dipanggil.
 * - Mengabaikan respons usang jika sesi sudah berganti/di-stop.
 * - Menerapkan backoff eksponensial saat jaringan gagal atau offline.
 */
export function createSessionPoller(options: SessionPollerOptions): SessionPoller {
  let timerId: ReturnType<typeof setTimeout> | null = null;
  let disposed = false;
  let inFlight = false;
  let failureCount = 0;

  const checkOnline = options.isOnline ?? (() => true);
  const checkHidden = options.isHidden ?? (() => false);

  const clearTimer = () => {
    if (timerId !== null) {
      clearTimeout(timerId);
      timerId = null;
    }
  };

  const getNextDelayMs = () => {
    if (failureCount === 0) {
      return BASE_POLL_INTERVAL_MS;
    }
    const exp = Math.min(failureCount, 4);
    return Math.min(BASE_POLL_INTERVAL_MS * 2 ** exp, MAX_POLL_BACKOFF_MS);
  };

  const scheduleNext = () => {
    if (disposed || inFlight || checkHidden()) {
      return;
    }
    clearTimer();
    timerId = setTimeout(() => {
      timerId = null;
      void tick();
    }, getNextDelayMs());
  };

  const tick = async () => {
    if (disposed || inFlight || checkHidden()) {
      return;
    }

    if (!checkOnline()) {
      failureCount += 1;
      options.onStatusChange?.({ isOffline: true, error: 'Koneksi terputus (offline).' });
      scheduleNext();
      return;
    }

    inFlight = true;
    let shouldScheduleNext = false;
    const requestSessionId = options.sessionId;
    try {
      const docs = await options.fetchDocuments(requestSessionId);
      if (disposed || requestSessionId !== options.sessionId) {
        return;
      }
      failureCount = 0;
      options.onStatusChange?.({ isOffline: false, error: null });
      options.onDocuments(requestSessionId, docs);

      if (hasPendingDocuments(docs)) {
        shouldScheduleNext = true;
      } else if (docs.some((d) => d.status === 'ready')) {
        options.onBecameReady(requestSessionId);
      }
    } catch (err) {
      if (disposed || requestSessionId !== options.sessionId) {
        return;
      }
      failureCount += 1;
      const offline = !checkOnline();
      const message = err instanceof Error ? err.message : 'Gagal memeriksa status dokumen.';
      options.onStatusChange?.({ isOffline: offline, error: message });
      shouldScheduleNext = true;
    } finally {
      inFlight = false;
      if (shouldScheduleNext) {
        scheduleNext();
      }
    }
  };

  return {
    start() {
      if (disposed) {
        return;
      }
      scheduleNext();
    },
    stop() {
      disposed = true;
      clearTimer();
    },
    handleVisibilityChange() {
      if (disposed) {
        return;
      }
      if (checkHidden()) {
        clearTimer();
      } else if (timerId === null && !inFlight) {
        scheduleNext();
      }
    },
    handleOnlineChange() {
      if (disposed) {
        return;
      }
      if (checkOnline()) {
        failureCount = 0;
        options.onStatusChange?.({ isOffline: false, error: null });
        if (!checkHidden() && timerId === null && !inFlight) {
          scheduleNext();
        }
      } else {
        options.onStatusChange?.({ isOffline: true, error: 'Koneksi terputus (offline).' });
      }
    },
  };
}

export interface UseSessionPollingParams {
  sessionId: string | undefined;
  documents: readonly DocumentItem[];
  fetchDocuments: (sessionId: string) => Promise<DocumentItem[]>;
  onDocumentsUpdated: (docs: DocumentItem[]) => void;
  onReadyToLoadMap: () => void;
}

export function useSessionPolling({
  sessionId,
  documents,
  fetchDocuments,
  onDocumentsUpdated,
  onReadyToLoadMap,
}: UseSessionPollingParams) {
  const [isOffline, setIsOffline] = useState(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false,
  );
  const [pollError, setPollError] = useState<string | null>(null);

  const shouldPoll = Boolean(sessionId && hasPendingDocuments(documents));

  const fetchRef = useRef(fetchDocuments);
  const onDocsRef = useRef(onDocumentsUpdated);
  const onReadyRef = useRef(onReadyToLoadMap);
  fetchRef.current = fetchDocuments;
  onDocsRef.current = onDocumentsUpdated;
  onReadyRef.current = onReadyToLoadMap;

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!sessionId || !shouldPoll) {
      return;
    }

    const activeSessionId = sessionId;
    const poller = createSessionPoller({
      sessionId: activeSessionId,
      fetchDocuments: (sid) => fetchRef.current(sid),
      onDocuments: (sid, docs) => {
        if (sid === activeSessionId) {
          onDocsRef.current(docs);
        }
      },
      onBecameReady: (sid) => {
        if (sid === activeSessionId) {
          onReadyRef.current();
        }
      },
      onStatusChange: (status) => {
        setIsOffline(status.isOffline);
        setPollError(status.error);
      },
      isOnline: () => (typeof navigator !== 'undefined' ? navigator.onLine : true),
      isHidden: () =>
        typeof document !== 'undefined' ? document.visibilityState === 'hidden' : false,
    });

    poller.start();
    const onVisibility = () => poller.handleVisibilityChange();
    const onOnlineStatus = () => poller.handleOnlineChange();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onOnlineStatus);
    window.addEventListener('offline', onOnlineStatus);

    return () => {
      poller.stop();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onOnlineStatus);
      window.removeEventListener('offline', onOnlineStatus);
    };
  }, [sessionId, shouldPoll]);

  return { isOffline, pollError };
}
