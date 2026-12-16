import type { DeleteDocumentPreviewResponse, DeleteDocumentResponse } from '@nodus/shared';
import type { StorageProvider } from '../adapters/index.js';
import type { AppDatabase } from '../db/index.js';
import {
  deleteDocumentInTransaction,
  getDocumentDeletePreviewInDb,
} from '../repositories/index.js';

export class DeleteDocumentError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 404 | 409,
  ) {
    super(message);
    this.name = 'DeleteDocumentError';
  }
}

export async function getDocumentDeletePreview(params: {
  userId: string;
  db: AppDatabase;
  documentId: string;
}): Promise<DeleteDocumentPreviewResponse> {
  const preview = await getDocumentDeletePreviewInDb(params.userId, params.db, params.documentId);
  if (!preview) {
    throw new DeleteDocumentError('Dokumen tidak ditemukan', 404);
  }
  return preview;
}

export async function deleteDocumentFromMap(params: {
  userId: string;
  db: AppDatabase;
  storage: StorageProvider;
  documentId: string;
}): Promise<DeleteDocumentResponse> {
  const outcome = await deleteDocumentInTransaction(params.userId, params.db, params.documentId);
  if (outcome.kind === 'not_found') {
    throw new DeleteDocumentError('Dokumen tidak ditemukan', 404);
  }
  if (outcome.kind === 'processing') {
    throw new DeleteDocumentError(
      'Dokumen sedang diproses. Tunggu hingga selesai sebelum menghapus.',
      409,
    );
  }

  // File fisik dihapus setelah transaksi DB berhasil; kegagalan hanya dicatat
  try {
    await params.storage.delete(outcome.storagePath);
  } catch (err) {
    console.warn('Gagal menghapus file fisik dokumen:', err);
  }

  return outcome.response;
}
