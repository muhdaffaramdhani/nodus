import { formatBytes, sanitizeFileName } from '@nodus/shared';
import { and, eq, inArray, isNull, lte } from 'drizzle-orm';
import type { StorageProvider } from '../adapters/types.js';
import type { AppDatabase } from '../db/index.js';
import { documents, pendingUploads } from '../db/schema.js';
import { detectDocumentTypeFromContent } from '../lib/file-validation.js';
import {
  getDocumentById,
  getNextDocumentOrderNo,
  type DocumentRow,
} from './document-repository.js';
import { isSessionOwnedByUser } from './ownership.js';
import { refundUsageReservation } from './usage-repository.js';

export type PendingUploadRow = typeof pendingUploads.$inferSelect;

export class PendingUploadError extends Error {
  readonly status: 400 | 404 | 409 | 413;

  constructor(status: 400 | 404 | 409 | 413, message: string) {
    super(message);
    this.name = 'PendingUploadError';
    this.status = status;
  }
}

export interface CreatePendingUploadInput {
  id: string;
  session_id: string;
  storage_path: string;
  usage_log_id: string | null;
  expires_at: Date;
}

export async function createPendingUpload(
  userId: string,
  db: AppDatabase,
  input: CreatePendingUploadInput,
): Promise<PendingUploadRow | null> {
  const owned = await isSessionOwnedByUser(userId, db, input.session_id);
  if (!owned) {
    return null;
  }

  const rows = await db
    .insert(pendingUploads)
    .values({
      id: input.id,
      user_id: userId,
      session_id: input.session_id,
      storage_path: input.storage_path,
      usage_log_id: input.usage_log_id,
      status: 'pending',
      expires_at: input.expires_at,
    })
    .returning();

  return rows[0] ?? null;
}

export async function listPendingUploadsBySession(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<PendingUploadRow[]> {
  return db
    .select()
    .from(pendingUploads)
    .where(and(eq(pendingUploads.user_id, userId), eq(pendingUploads.session_id, sessionId)));
}

export async function cancelPendingUploadAndRefund(
  userId: string,
  db: AppDatabase,
  uploadId: string,
  now = new Date(),
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(pendingUploads)
      .set({ status: 'cancelled' })
      .where(
        and(
          eq(pendingUploads.id, uploadId),
          eq(pendingUploads.user_id, userId),
          eq(pendingUploads.status, 'pending'),
        ),
      )
      .returning();

    const row = updated[0];
    if (!row) {
      return false;
    }

    if (row.usage_log_id) {
      await refundUsageReservation(tx as unknown as AppDatabase, row.usage_log_id, now);
    }
    return true;
  });
}

async function markPendingObjectDeleted(
  db: AppDatabase,
  uploadId: string,
  now = new Date(),
): Promise<void> {
  await db
    .update(pendingUploads)
    .set({ object_deleted_at: now })
    .where(and(eq(pendingUploads.id, uploadId), isNull(pendingUploads.object_deleted_at)));
}

export interface FinalizePendingUploadParams {
  userId: string;
  db: AppDatabase;
  sessionId: string;
  uploadId: string;
  fileName: string;
  storage: StorageProvider;
  maxUploadBytes: number;
  now?: Date;
}

export async function finalizePendingUpload({
  userId,
  db,
  sessionId,
  uploadId,
  fileName,
  storage,
  maxUploadBytes,
  now = new Date(),
}: FinalizePendingUploadParams): Promise<{ document: DocumentRow; alreadyFinalized: boolean }> {
  const preCheck = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(pendingUploads)
      .where(
        and(
          eq(pendingUploads.id, uploadId),
          eq(pendingUploads.user_id, userId),
          eq(pendingUploads.session_id, sessionId),
        ),
      )
      .for('update')
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new PendingUploadError(404, 'Unggahan tidak ditemukan');
    }

    if (row.status === 'finalized' && row.finalized_document_id) {
      const existingDoc = await getDocumentById(
        userId,
        tx as unknown as AppDatabase,
        row.finalized_document_id,
      );
      if (existingDoc) {
        return { kind: 'finalized' as const, document: existingDoc };
      }
      throw new PendingUploadError(404, 'Dokumen sudah tidak ditemukan');
    }

    if (row.status !== 'pending') {
      throw new PendingUploadError(
        409,
        'Sesi unggah sudah kedaluwarsa atau dibatalkan. Silakan unggah ulang berkas.',
      );
    }

    if (row.expires_at.getTime() <= now.getTime()) {
      await tx
        .update(pendingUploads)
        .set({ status: 'expired' })
        .where(and(eq(pendingUploads.id, row.id), eq(pendingUploads.status, 'pending')));

      if (row.usage_log_id) {
        await refundUsageReservation(tx as unknown as AppDatabase, row.usage_log_id, now);
      }
      return { kind: 'expired' as const };
    }

    return { kind: 'pending' as const, row };
  });

  if (preCheck.kind === 'finalized') {
    return { document: preCheck.document, alreadyFinalized: true };
  }
  if (preCheck.kind === 'expired') {
    throw new PendingUploadError(
      409,
      'Sesi unggah sudah kedaluwarsa. Silakan unggah ulang berkas.',
    );
  }

  const pendingRow = preCheck.row;

  // Periksa ukuran dan magic bytes dari storage (gunakan prefix 8 KB lebih dulu jika tersedia)
  let bytesForValidation: Uint8Array | null = null;
  let actualSize: number | null = null;

  if (storage.getPrefix) {
    const prefixRes = await storage.getPrefix(pendingRow.storage_path, 8192);
    if (!prefixRes) {
      throw new PendingUploadError(400, 'Berkas belum ditemukan di penyimpanan.');
    }
    bytesForValidation = prefixRes.prefix;
    actualSize = prefixRes.totalSize ?? prefixRes.prefix.byteLength;
  } else {
    const full = await storage.get(pendingRow.storage_path);
    if (!full) {
      throw new PendingUploadError(400, 'Berkas belum ditemukan di penyimpanan.');
    }
    bytesForValidation = full;
    actualSize = full.byteLength;
  }

  if (actualSize <= 0) {
    await cancelPendingUploadAndRefund(userId, db, pendingRow.id, now);
    await storage
      .delete(pendingRow.storage_path)
      .then(() => markPendingObjectDeleted(db, pendingRow.id, now))
      .catch(() => {});
    throw new PendingUploadError(400, 'File kosong tidak dapat diunggah.');
  }

  if (actualSize > maxUploadBytes) {
    await cancelPendingUploadAndRefund(userId, db, pendingRow.id, now);
    await storage
      .delete(pendingRow.storage_path)
      .then(() => markPendingObjectDeleted(db, pendingRow.id, now))
      .catch(() => {});
    throw new PendingUploadError(
      413,
      `Ukuran file melebihi batas maksimal ${formatBytes(maxUploadBytes)}.`,
    );
  }

  let detectedType = detectDocumentTypeFromContent(bytesForValidation, fileName);
  if (!detectedType && actualSize > bytesForValidation.byteLength) {
    const fullBytes = await storage.get(pendingRow.storage_path);
    if (fullBytes) {
      detectedType = detectDocumentTypeFromContent(fullBytes, fileName);
    }
  }

  if (!detectedType) {
    await cancelPendingUploadAndRefund(userId, db, pendingRow.id, now);
    await storage
      .delete(pendingRow.storage_path)
      .then(() => markPendingObjectDeleted(db, pendingRow.id, now))
      .catch(() => {});
    throw new PendingUploadError(
      400,
      'Tipe atau isi file tidak valid. Pastikan file adalah PDF, DOCX, PPTX, TXT, atau gambar (PNG/JPG/WEBP) asli.',
    );
  }

  const safeName = sanitizeFileName(fileName);
  const resolvedType = detectedType;

  return db.transaction(async (tx) => {
    const lockedRows = await tx
      .select()
      .from(pendingUploads)
      .where(and(eq(pendingUploads.id, pendingRow.id), eq(pendingUploads.user_id, userId)))
      .for('update')
      .limit(1);

    const current = lockedRows[0];
    if (!current) {
      throw new PendingUploadError(404, 'Unggahan tidak ditemukan');
    }

    if (current.status === 'finalized' && current.finalized_document_id) {
      const existingDoc = await getDocumentById(
        userId,
        tx as unknown as AppDatabase,
        current.finalized_document_id,
      );
      if (existingDoc) {
        return { document: existingDoc, alreadyFinalized: true };
      }
      throw new PendingUploadError(404, 'Dokumen sudah tidak ditemukan');
    }

    if (current.status !== 'pending' || current.expires_at.getTime() <= now.getTime()) {
      throw new PendingUploadError(
        409,
        'Sesi unggah sudah kedaluwarsa. Silakan unggah ulang berkas.',
      );
    }

    const orderNo = await getNextDocumentOrderNo(userId, tx as unknown as AppDatabase, sessionId);
    const insertedDocs = await tx
      .insert(documents)
      .values({
        id: current.id,
        user_id: userId,
        session_id: sessionId,
        file_name: safeName,
        file_type: resolvedType,
        order_no: orderNo,
        page_count: null,
        status: 'uploaded',
        storage_path: current.storage_path,
      })
      .returning();

    const createdDoc = insertedDocs[0];
    if (!createdDoc) {
      throw new PendingUploadError(400, 'Gagal menyimpan data dokumen.');
    }

    await tx
      .update(pendingUploads)
      .set({
        status: 'finalized',
        finalized_document_id: createdDoc.id,
      })
      .where(eq(pendingUploads.id, current.id));

    return { document: createdDoc, alreadyFinalized: false };
  });
}

export interface CleanupPendingUploadsParams {
  db: AppDatabase;
  storage: StorageProvider;
  userId?: string;
  sessionId?: string;
  limit?: number;
  now?: Date;
}

export async function cleanupExpiredPendingUploads({
  db,
  storage,
  userId,
  sessionId,
  limit = 10,
  now = new Date(),
}: CleanupPendingUploadsParams): Promise<{ expiredCount: number; deletedObjects: number }> {
  const expiredCount = await db.transaction(async (tx) => {
    const conditions = [eq(pendingUploads.status, 'pending'), lte(pendingUploads.expires_at, now)];
    if (userId) {
      conditions.push(eq(pendingUploads.user_id, userId));
    }
    if (sessionId) {
      conditions.push(eq(pendingUploads.session_id, sessionId));
    }

    const dueRows = await tx
      .select()
      .from(pendingUploads)
      .where(and(...conditions))
      .for('update', { skipLocked: true })
      .limit(limit);

    if (dueRows.length === 0) {
      return 0;
    }

    const dueIds = dueRows.map((r) => r.id);
    await tx
      .update(pendingUploads)
      .set({ status: 'expired' })
      .where(and(inArray(pendingUploads.id, dueIds), eq(pendingUploads.status, 'pending')));

    for (const row of dueRows) {
      if (row.usage_log_id) {
        await refundUsageReservation(tx as unknown as AppDatabase, row.usage_log_id, now);
      }
    }

    return dueRows.length;
  });

  // Hapus objek storage yang belum terhapus untuk status expired/cancelled
  const deleteConditions = [
    inArray(pendingUploads.status, ['expired', 'cancelled']),
    isNull(pendingUploads.object_deleted_at),
  ];
  if (userId) {
    deleteConditions.push(eq(pendingUploads.user_id, userId));
  }
  if (sessionId) {
    deleteConditions.push(eq(pendingUploads.session_id, sessionId));
  }

  const orphanRows = await db
    .select()
    .from(pendingUploads)
    .where(and(...deleteConditions))
    .limit(limit);

  let deletedObjects = 0;
  for (const row of orphanRows) {
    try {
      await storage.delete(row.storage_path);
      await markPendingObjectDeleted(db, row.id, now);
      deletedObjects++;
    } catch {
      // Biarkan object_deleted_at tetap NULL agar pembersihan berikutnya mencoba lagi
    }
  }

  return { expiredCount, deletedObjects };
}
