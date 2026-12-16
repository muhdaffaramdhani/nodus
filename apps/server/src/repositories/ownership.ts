import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { sessions } from '../db/schema.js';

/**
 * Memastikan sesi ada dan dimiliki oleh `userId`.
 * Mengembalikan `false` baik jika sesi tidak ada maupun jika dimiliki user lain,
 * agar tidak membocorkan keberadaan data milik user lain.
 */
export async function isSessionOwnedByUser(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<boolean> {
  const rows = await db
    .select({ id: sessions.id })
    .from(sessions)
    .where(and(eq(sessions.id, sessionId), eq(sessions.user_id, userId)))
    .limit(1);
  return rows.length > 0;
}
