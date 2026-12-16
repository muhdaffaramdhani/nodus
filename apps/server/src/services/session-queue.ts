const sessionTailMap = new Map<string, Promise<unknown>>();

/**
 * Menjalankan tugas pemrosesan dokumen secara berurutan per `sessionId`
 * sehingga hanya ada satu dokumen aktif per sesi pada satu waktu.
 */
export function enqueueSessionTask<T>(sessionId: string, task: () => Promise<T>): Promise<T> {
  const previous = sessionTailMap.get(sessionId) ?? Promise.resolve();
  const next = previous.then(task, task);

  const cleanup = next.then(
    () => {
      if (sessionTailMap.get(sessionId) === cleanup) {
        sessionTailMap.delete(sessionId);
      }
    },
    () => {
      if (sessionTailMap.get(sessionId) === cleanup) {
        sessionTailMap.delete(sessionId);
      }
    },
  );

  sessionTailMap.set(sessionId, cleanup);
  return next;
}
