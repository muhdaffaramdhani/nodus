import { applyMergeRequestSchema } from '@nodus/shared';
import { Hono } from 'hono';
import type { QuotaPolicy, StorageProvider } from '../adapters/types.js';
import type { AppEnv } from '../config/env.js';
import type { DatabaseContext } from '../db/index.js';
import type { LlmService } from '../llm/client.js';
import type { AppVariables } from '../middleware/auth.js';
import {
  applyMergeDraftInTransaction,
  getDocumentById,
  getSessionById,
  listPendingMergeDraftsBySession,
  rejectMergeDraftPending,
} from '../repositories/index.js';
import { mergeDocumentForDocument, MergeDocumentError } from '../services/merge-document.js';
import { enqueueSessionTask } from '../services/session-queue.js';

export interface MergeRouterDeps {
  env: AppEnv;
  db: DatabaseContext;
  storage: StorageProvider;
  llm: LlmService;
  quota?: QuotaPolicy;
}

export function createMergeRouter({ env, db, storage, llm, quota }: MergeRouterDeps) {
  const router = new Hono<{ Variables: AppVariables }>();

  router.post('/documents/:documentId/merge', async (c) => {
    const { userId, email } = c.get('auth');
    const documentId = c.req.param('documentId');

    const doc = await getDocumentById(userId, db.db, documentId);
    if (!doc) {
      return c.json({ error: 'Dokumen tidak ditemukan' }, 404);
    }

    if (quota?.checkDocumentProcessRetry) {
      const retryCheck = await quota.checkDocumentProcessRetry(
        userId,
        documentId,
        doc.status === 'failed',
        email,
      );
      if (!retryCheck.allowed) {
        return c.json({ error: retryCheck.reason ?? 'Batas pemrosesan dokumen tercapai.' }, 429);
      }
    }

    try {
      const result = await enqueueSessionTask(doc.session_id, () =>
        mergeDocumentForDocument({
          userId,
          db: db.db,
          storage,
          llm,
          env,
          documentId,
        }),
      );
      return c.json(result);
    } catch (err) {
      if (err instanceof MergeDocumentError) {
        return c.json({ error: err.message }, err.statusCode);
      }
      const message = err instanceof Error ? err.message : 'Gagal menggabungkan dokumen.';
      return c.json({ error: message }, 422);
    }
  });

  router.get('/sessions/:sessionId/merge-drafts', async (c) => {
    const { userId } = c.get('auth');
    const sessionId = c.req.param('sessionId');

    const session = await getSessionById(userId, db.db, sessionId);
    if (!session) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }

    const drafts = await listPendingMergeDraftsBySession(userId, db.db, sessionId);
    return c.json({ drafts });
  });

  router.post('/merge-drafts/:draftId/apply', async (c) => {
    const raw: unknown = await c.req.json().catch(() => null);
    const parsed = applyMergeRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'Pilihan operasi tidak valid' },
        400,
      );
    }

    const { userId } = c.get('auth');
    const result = await applyMergeDraftInTransaction(userId, db.db, {
      draftId: c.req.param('draftId'),
      selectedIndices: parsed.data.selected_indices,
    });

    if (result.kind === 'not_found') {
      return c.json({ error: 'Draf penggabungan tidak ditemukan' }, 404);
    }
    if (result.kind === 'rejected') {
      return c.json({ error: 'Draf ini sudah ditolak dan tidak dapat diterapkan' }, 409);
    }
    if (result.kind === 'already_applied') {
      return c.json(
        {
          draft_id: result.draft_id,
          status: 'applied',
          already_applied: true,
          applied_count: 0,
          created_node_ids: [],
          updated_node_ids: [],
          skipped_operations: [],
        },
        200,
      );
    }

    return c.json({
      draft_id: result.draft_id,
      status: 'applied',
      already_applied: false,
      applied_count: result.applied_count,
      created_node_ids: result.created_node_ids,
      updated_node_ids: result.updated_node_ids,
      skipped_operations: result.skipped_operations,
    });
  });

  router.post('/merge-drafts/:draftId/reject', async (c) => {
    const { userId } = c.get('auth');
    const outcome = await rejectMergeDraftPending(userId, db.db, c.req.param('draftId'));
    if (outcome === 'not_found') {
      return c.json({ error: 'Draf penggabungan tidak ditemukan' }, 404);
    }
    if (outcome === 'already_processed') {
      return c.json({ error: 'Draf ini sudah diproses sebelumnya' }, 409);
    }
    return c.json({ ok: true, status: 'rejected' });
  });

  return router;
}
