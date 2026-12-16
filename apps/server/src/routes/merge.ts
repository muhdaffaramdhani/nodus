import { Hono } from 'hono';
import type { StorageProvider } from '../adapters/types.js';
import type { AppEnv } from '../config/env.js';
import type { DatabaseContext } from '../db/index.js';
import type { LlmService } from '../llm/client.js';
import type { AppVariables } from '../middleware/auth.js';
import {
  getDocumentById,
  getSessionById,
  listPendingMergeDraftsBySession,
} from '../repositories/index.js';
import { mergeDocumentForDocument, MergeDocumentError } from '../services/merge-document.js';
import { enqueueSessionTask } from '../services/session-queue.js';

export interface MergeRouterDeps {
  env: AppEnv;
  db: DatabaseContext;
  storage: StorageProvider;
  llm: LlmService;
}

export function createMergeRouter({ env, db, storage, llm }: MergeRouterDeps) {
  const router = new Hono<{ Variables: AppVariables }>();

  router.post('/documents/:documentId/merge', async (c) => {
    const { userId } = c.get('auth');
    const documentId = c.req.param('documentId');

    const doc = await getDocumentById(userId, db.db, documentId);
    if (!doc) {
      return c.json({ error: 'Dokumen tidak ditemukan' }, 404);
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

  return router;
}
