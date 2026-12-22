import { randomUUID } from 'node:crypto';
import {
  finalizeUploadSchema,
  formatBytes,
  processDocumentStepRequestSchema,
  requestUploadUrlResponseSchema,
  requestUploadUrlSchema,
  sanitizeFileName,
  splitDocumentToSessionRequestSchema,
} from '@nodus/shared';
import { Hono } from 'hono';
import { StorageProviderError } from '../adapters/hosted-storage.js';
import type { QuotaPolicy, StorageProvider } from '../adapters/types.js';
import type { AppEnv } from '../config/env.js';
import type { DatabaseContext } from '../db/index.js';
import { detectDocumentTypeFromContent } from '../lib/file-validation.js';
import type { LlmService } from '../llm/index.js';
import type { AppVariables } from '../middleware/auth.js';
import {
  cancelPendingUploadAndRefund,
  cleanupExpiredPendingUploads,
  createDocument,
  createPendingUpload,
  finalizePendingUpload,
  getDocumentById,
  getNextDocumentOrderNo,
  getSessionById,
  listDocumentsBySession,
  PendingUploadError,
  type DocumentRow,
} from '../repositories/index.js';
import {
  deleteDocumentFromMap,
  DeleteDocumentError,
  getDocumentDeletePreview,
} from '../services/delete-document.js';
import {
  processDocumentStep,
  ProcessStepError,
  runDocumentStepsToCompletion,
} from '../services/process-document-step.js';
import {
  splitDocumentToNewSession,
  SplitDocumentSessionError,
} from '../services/split-document-session.js';
import { enqueueSessionTask } from '../services/session-queue.js';

function toPublicDocument(doc: DocumentRow) {
  return {
    id: doc.id,
    user_id: doc.user_id,
    session_id: doc.session_id,
    file_name: doc.file_name,
    file_type: doc.file_type,
    order_no: doc.order_no,
    page_count: doc.page_count,
    status: doc.status,
    error_message: doc.error_message,
    storage_path: doc.storage_path,
    completed_chunks: doc.completed_chunks,
    total_chunks: doc.total_chunks,
    created_at: doc.created_at,
  };
}

export interface DocumentsRouterDeps {
  env: AppEnv;
  db: DatabaseContext;
  storage: StorageProvider;
  quota: QuotaPolicy;
  llm: LlmService;
}

export function createDocumentsRouter({ env, db, storage, quota, llm }: DocumentsRouterDeps) {
  const router = new Hono<{ Variables: AppVariables }>();

  const directUploadSupported = typeof storage.createSignedUploadUrl === 'function';
  const effectiveMaxUploadBytes =
    env.APP_MODE === 'hosted' && !directUploadSupported
      ? Math.min(env.MAX_UPLOAD_BYTES, env.HOSTED_MAX_UPLOAD_BYTES)
      : env.MAX_UPLOAD_BYTES;
  const serverBodyLimitBytes =
    env.APP_MODE === 'hosted'
      ? Math.min(env.MAX_UPLOAD_BYTES, env.HOSTED_MAX_UPLOAD_BYTES)
      : env.MAX_UPLOAD_BYTES;

  router.get('/sessions/:sessionId/documents', async (c) => {
    const { userId } = c.get('auth');
    const sessionId = c.req.param('sessionId');

    const session = await getSessionById(userId, db.db, sessionId);
    if (!session) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }

    const docs = await listDocumentsBySession(userId, db.db, sessionId);
    return c.json({
      documents: docs.map(toPublicDocument),
      limits: {
        max_upload_bytes: effectiveMaxUploadBytes,
        max_upload_pages: env.MAX_UPLOAD_PAGES,
      },
    });
  });

  router.post('/sessions/:sessionId/documents/upload-url', async (c) => {
    if (!storage.createSignedUploadUrl) {
      return c.json({ error: 'Unggah langsung hanya tersedia pada mode hosted.' }, 400);
    }

    const { userId, email } = c.get('auth');
    const sessionId = c.req.param('sessionId');

    const session = await getSessionById(userId, db.db, sessionId);
    if (!session) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }

    // Lazy cleanup terbatas (best-effort) agar kuota reservasi kedaluwarsa cepat kembali
    await cleanupExpiredPendingUploads({ db: db.db, storage, userId, limit: 5 }).catch(() => {});

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Payload JSON tidak valid' }, 400);
    }

    const parsed = requestUploadUrlSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Data unggahan tidak valid' }, 400);
    }

    if (parsed.data.file_size > env.MAX_UPLOAD_BYTES) {
      return c.json(
        { error: `Ukuran file melebihi batas maksimal ${formatBytes(env.MAX_UPLOAD_BYTES)}.` },
        413,
      );
    }

    const ext = parsed.data.file_name.toLowerCase().split('.').pop() ?? '';
    const allowedExts = new Set(['pdf', 'docx', 'pptx', 'txt', 'png', 'jpg', 'jpeg', 'webp']);
    if (!allowedExts.has(ext)) {
      return c.json(
        {
          error:
            'Ekstensi file tidak didukung. Gunakan PDF, DOCX, PPTX, TXT, atau gambar (PNG/JPG/WEBP).',
        },
        400,
      );
    }

    const quotaCheck = quota.reserveUploadQuota
      ? await quota.reserveUploadQuota(userId, email)
      : await quota.checkAndConsume(userId, 'upload', email);
    if (!quotaCheck.allowed) {
      return c.json({ error: quotaCheck.reason ?? 'Kuota unggahan harian telah habis.' }, 429);
    }

    const uploadId = randomUUID();
    const storagePath = `sessions/${sessionId}/${uploadId}`;
    const expiresAt = new Date(Date.now() + env.PENDING_UPLOAD_TTL_SECONDS * 1000);

    const pending = await createPendingUpload(userId, db.db, {
      id: uploadId,
      session_id: sessionId,
      storage_path: storagePath,
      usage_log_id: quotaCheck.usageLogId ?? null,
      expires_at: expiresAt,
    });
    if (!pending) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }

    try {
      const signed = await storage.createSignedUploadUrl(storagePath);
      return c.json(
        requestUploadUrlResponseSchema.parse({
          upload_id: uploadId,
          upload_url: signed.signedUrl,
          storage_path: storagePath,
          expires_at: expiresAt.toISOString(),
        }),
        201,
      );
    } catch (error) {
      await cancelPendingUploadAndRefund(userId, db.db, uploadId).catch(() => {});
      if (error instanceof StorageProviderError) {
        return c.json({ error: error.message }, error.status as 400 | 404 | 413 | 500 | 502 | 504);
      }
      throw error;
    }
  });

  router.post('/sessions/:sessionId/documents/finalize', async (c) => {
    const { userId } = c.get('auth');
    const sessionId = c.req.param('sessionId');

    const session = await getSessionById(userId, db.db, sessionId);
    if (!session) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return c.json({ error: 'Payload JSON tidak valid' }, 400);
    }

    const parsed = finalizeUploadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Data unggahan tidak valid' }, 400);
    }

    try {
      const result = await finalizePendingUpload({
        userId,
        db: db.db,
        sessionId,
        uploadId: parsed.data.upload_id,
        fileName: parsed.data.file_name,
        storage,
        maxUploadBytes: env.MAX_UPLOAD_BYTES,
      });
      return c.json(
        { document: toPublicDocument(result.document) },
        result.alreadyFinalized ? 200 : 201,
      );
    } catch (error) {
      if (error instanceof PendingUploadError) {
        return c.json({ error: error.message }, error.status);
      }
      if (error instanceof StorageProviderError) {
        return c.json({ error: error.message }, error.status as 400 | 404 | 413 | 500 | 502 | 504);
      }
      throw error;
    }
  });

  router.post('/sessions/:sessionId/documents', async (c) => {
    const { userId, email } = c.get('auth');
    const sessionId = c.req.param('sessionId');

    const session = await getSessionById(userId, db.db, sessionId);
    if (!session) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }

    const body = await c.req.parseBody().catch(() => null);
    const file = body?.['file'];
    if (!(file instanceof File)) {
      return c.json({ error: 'Berkas wajib disertakan pada field "file".' }, 400);
    }

    if (file.size <= 0) {
      return c.json({ error: 'File kosong tidak dapat diunggah.' }, 400);
    }

    const quotaCheck = await quota.checkAndConsume(userId, 'upload', email);
    if (!quotaCheck.allowed) {
      return c.json({ error: quotaCheck.reason ?? 'Kuota unggahan harian telah habis.' }, 429);
    }

    if (file.size > serverBodyLimitBytes) {
      return c.json(
        { error: `Ukuran file melebihi batas maksimal ${formatBytes(serverBodyLimitBytes)}.` },
        413,
      );
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.byteLength === 0) {
      return c.json({ error: 'File kosong tidak dapat diunggah.' }, 400);
    }
    if (bytes.byteLength > serverBodyLimitBytes) {
      return c.json(
        { error: `Ukuran file melebihi batas maksimal ${formatBytes(serverBodyLimitBytes)}.` },
        413,
      );
    }

    const detectedType = detectDocumentTypeFromContent(bytes, file.name);
    if (!detectedType) {
      return c.json(
        {
          error:
            'Tipe atau isi file tidak valid. Pastikan file adalah PDF, DOCX, PPTX, TXT, atau gambar (PNG/JPG/WEBP) asli.',
        },
        400,
      );
    }

    const docId = randomUUID();
    const safeName = sanitizeFileName(file.name);
    // Nama file asli TIDAK dipakai di storage_path; gunakan UUID untuk mencegah path traversal.
    const storagePath = `sessions/${sessionId}/${docId}`;
    await storage.put(storagePath, bytes);

    try {
      const orderNo = await getNextDocumentOrderNo(userId, db.db, sessionId);
      const doc = await createDocument(userId, db.db, {
        id: docId,
        session_id: sessionId,
        file_name: safeName,
        file_type: detectedType,
        order_no: orderNo,
        page_count: null,
        status: 'uploaded',
        storage_path: storagePath,
      });

      if (!doc) {
        await storage.delete(storagePath);
        return c.json({ error: 'Sesi tidak ditemukan' }, 404);
      }

      return c.json({ document: toPublicDocument(doc) }, 201);
    } catch (error) {
      await storage.delete(storagePath).catch(() => {});
      throw error;
    }
  });

  router.get('/documents/:documentId/download-url', async (c) => {
    const { userId } = c.get('auth');
    const documentId = c.req.param('documentId');

    const doc = await getDocumentById(userId, db.db, documentId);
    if (!doc) {
      return c.json({ error: 'Dokumen tidak ditemukan' }, 404);
    }

    if (!storage.getSignedUrl) {
      return c.json({ error: 'Tautan unduhan sementara hanya tersedia pada mode hosted.' }, 400);
    }

    try {
      const url = await storage.getSignedUrl(doc.storage_path);
      return c.json({
        url,
        expires_in: env.SUPABASE_SIGNED_URL_EXPIRES_SECONDS,
      });
    } catch (error) {
      if (error instanceof StorageProviderError) {
        return c.json({ error: error.message }, error.status as 400 | 404 | 413 | 500 | 502 | 504);
      }
      throw error;
    }
  });

  router.get('/documents/:documentId/delete-preview', async (c) => {
    const { userId } = c.get('auth');
    const documentId = c.req.param('documentId');

    try {
      const preview = await getDocumentDeletePreview({
        userId,
        db: db.db,
        documentId,
      });
      return c.json(preview);
    } catch (error) {
      if (error instanceof DeleteDocumentError) {
        return c.json({ error: error.message }, error.statusCode);
      }
      throw error;
    }
  });

  router.delete('/documents/:documentId', async (c) => {
    const { userId } = c.get('auth');
    const documentId = c.req.param('documentId');

    try {
      const result = await deleteDocumentFromMap({
        userId,
        db: db.db,
        storage,
        documentId,
      });
      return c.json(result);
    } catch (error) {
      if (error instanceof DeleteDocumentError) {
        return c.json({ error: error.message }, error.statusCode);
      }
      throw error;
    }
  });

  router.post('/sessions/:sessionId/documents/:documentId/process', async (c) => {
    const { userId, email } = c.get('auth');
    const sessionId = c.req.param('sessionId');
    const documentId = c.req.param('documentId');

    const session = await getSessionById(userId, db.db, sessionId);
    if (!session) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }

    const doc = await getDocumentById(userId, db.db, documentId);
    if (!doc || doc.session_id !== sessionId) {
      return c.json({ error: 'Dokumen tidak ditemukan' }, 404);
    }

    const rawBody: unknown = await c.req.json().catch(() => ({}));
    const parsedBody = processDocumentStepRequestSchema.safeParse(rawBody);
    if (!parsedBody.success) {
      return c.json({ error: 'Parameter pemrosesan tidak valid' }, 400);
    }

    // Batas percobaan ulang harian hanya dihitung saat dokumen berstatus failed
    if (doc.status === 'failed' && quota.checkDocumentProcessRetry) {
      const retryCheck = await quota.checkDocumentProcessRetry(userId, documentId, true, email);
      if (!retryCheck.allowed) {
        return c.json({ error: retryCheck.reason ?? 'Batas pemrosesan dokumen tercapai.' }, 429);
      }
    }

    try {
      const expectedChunk = parsedBody.data.expected_chunk;
      if (expectedChunk !== undefined) {
        const stepRes = await processDocumentStep({
          userId,
          db: db.db,
          storage,
          llm,
          env,
          sessionId,
          documentId,
          expectedChunk,
        });
        return c.json({
          ...stepRes,
          document: toPublicDocument(stepRes.document),
        });
      }

      const fullRes = await enqueueSessionTask(sessionId, () =>
        runDocumentStepsToCompletion({
          userId,
          db: db.db,
          storage,
          llm,
          env,
          sessionId,
          documentId,
        }),
      );
      return c.json({
        ...fullRes,
        document: toPublicDocument(fullRes.document),
      });
    } catch (error) {
      if (error instanceof ProcessStepError) {
        return c.json({ error: error.message }, error.status);
      }
      const message = error instanceof Error ? error.message : 'Gagal memproses dokumen.';
      return c.json({ error: message }, 422);
    }
  });

  router.post('/documents/:documentId/split-to-session', async (c) => {
    const { userId } = c.get('auth');
    const documentId = c.req.param('documentId');

    const rawBody: unknown = await c.req.json().catch(() => null);
    const parsed = splitDocumentToSessionRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Judul sesi tidak valid' }, 400);
    }

    try {
      const result = await splitDocumentToNewSession({
        userId,
        db: db.db,
        documentId,
        title: parsed.data.title,
      });
      return c.json(result, 201);
    } catch (error) {
      if (error instanceof SplitDocumentSessionError) {
        return c.json({ error: error.message }, error.statusCode);
      }
      throw error;
    }
  });

  return router;
}
