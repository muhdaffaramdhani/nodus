import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/index.js';
import { transitionDocumentStatus } from '../repositories/index.js';
import { DEFAULT_CHARS_PER_PAGE, DEFAULT_CHUNK_TARGET_CHARS, chunkSections } from './chunker.js';
import { DEFAULT_MAX_DOCX_UNCOMPRESSED_BYTES, extractDocxSections } from './docx.js';
import { extractPptxDocument } from './pptx.js';
import { extractTxtSections } from './txt.js';
import { ExtractionError, type ExtractionResult } from './types.js';

export interface ExtractTextOptions {
  maxPages?: number;
  chunkTargetChars?: number;
  charsPerPage?: number;
  maxDocxUncompressedBytes?: number;
}

export async function extractTextDocument(
  fileType: 'txt' | 'docx' | 'pptx',
  bytes: Uint8Array,
  options: ExtractTextOptions = {},
): Promise<ExtractionResult> {
  if (fileType === 'pptx') {
    return extractPptxDocument(bytes, {
      maxPages: options.maxPages,
      chunkTargetChars: options.chunkTargetChars,
      maxUncompressedBytes: options.maxDocxUncompressedBytes,
    });
  }

  const sections =
    fileType === 'txt'
      ? extractTxtSections(bytes)
      : await extractDocxSections(
          bytes,
          options.maxDocxUncompressedBytes ?? DEFAULT_MAX_DOCX_UNCOMPRESSED_BYTES,
        );

  const { chunks, pageCount } = chunkSections(sections, {
    targetChars: options.chunkTargetChars ?? DEFAULT_CHUNK_TARGET_CHARS,
    charsPerPage: options.charsPerPage ?? DEFAULT_CHARS_PER_PAGE,
  });

  if (chunks.length === 0) {
    throw new ExtractionError('Dokumen tidak mengandung teks yang dapat diproses.');
  }

  const maxPages = options.maxPages ?? 100;
  if (pageCount > maxPages) {
    throw new ExtractionError(
      `Perkiraan jumlah halaman (${pageCount}) melebihi batas maksimal ${maxPages} halaman.`,
    );
  }

  return {
    chunks,
    pageCount,
    isEstimatedPages: true,
  };
}

/**
 * Menjalankan ekstraksi TXT/DOCX/PPTX dengan transisi status terpusat (uploaded -> processing -> failed jika error).
 */
export async function extractDocumentWithStatus(
  userId: string,
  db: AppDatabase,
  documentId: string,
  fileType: 'txt' | 'docx' | 'pptx',
  bytes: Uint8Array,
  env: AppEnv,
): Promise<ExtractionResult> {
  await transitionDocumentStatus(userId, db, documentId, 'processing');
  try {
    return await extractTextDocument(fileType, bytes, {
      maxPages: env.MAX_UPLOAD_PAGES,
      chunkTargetChars: env.CHUNK_TARGET_CHARS,
      charsPerPage: env.CHARS_PER_PAGE,
      maxDocxUncompressedBytes: env.MAX_DOCX_UNCOMPRESSED_BYTES,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal mengekstrak isi dokumen.';
    await transitionDocumentStatus(userId, db, documentId, 'failed', {
      errorMessage: message,
    });
    throw error;
  }
}

export * from './types.js';
export * from './txt.js';
export * from './docx.js';
export * from './pptx.js';
export * from './multimodal.js';
export * from './chunker.js';
