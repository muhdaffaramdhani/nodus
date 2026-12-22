import { randomUUID } from 'node:crypto';
import { MAX_IMPORT_JSON_BYTES, validateMapExportPayload } from '@nodus/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { StorageProvider } from '../adapters/types.js';
import type { DatabaseContext } from '../db/index.js';
import type { AppVariables } from '../middleware/auth.js';
import {
  createSession,
  deleteSession,
  getSessionById,
  importSessionFromJsonInTransaction,
  listDocumentsBySession,
  listLinksBySession,
  listNodeSourcesBySession,
  listNodesBySession,
  listPendingUploadsBySession,
  listSessionsWithStats,
  refundUsageReservation,
  renameSession,
} from '../repositories/index.js';

const sessionTitleBodySchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, 'Judul sesi wajib diisi')
    .max(120, 'Judul sesi maksimal 120 karakter'),
});

export interface SessionsRouterDeps {
  db: DatabaseContext;
  storage: StorageProvider;
}

export function createSessionsRouter({ db, storage }: SessionsRouterDeps) {
  const router = new Hono<{ Variables: AppVariables }>();

  router.get('/', async (c) => {
    const { userId } = c.get('auth');
    const items = await listSessionsWithStats(userId, db.db);
    return c.json({ sessions: items });
  });

  router.post('/', async (c) => {
    const raw: unknown = await c.req.json().catch(() => null);
    const parsed = sessionTitleBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Input sesi tidak valid' }, 400);
    }

    const { userId } = c.get('auth');
    const session = await createSession(userId, db.db, {
      id: randomUUID(),
      title: parsed.data.title,
    });
    return c.json(
      {
        session: {
          ...session,
          document_count: 0,
          node_count: 0,
        },
      },
      201,
    );
  });

  router.post('/import-json', async (c) => {
    const rawBuffer = await c.req.arrayBuffer();
    if (rawBuffer.byteLength > MAX_IMPORT_JSON_BYTES) {
      return c.json({ error: 'Ukuran berkas melebihi batas maksimal 2 MB.' }, 413);
    }

    const rawText = new TextDecoder('utf-8', { fatal: false }).decode(rawBuffer);
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(rawText);
    } catch {
      return c.json({ error: 'Berkas bukan JSON yang valid.' }, 400);
    }

    const validated = validateMapExportPayload(parsedJson);
    if (!validated.success) {
      return c.json({ error: validated.error, code: validated.code }, 400);
    }

    const { userId } = c.get('auth');
    const result = await importSessionFromJsonInTransaction(userId, db.db, validated.data);
    return c.json(result, 201);
  });

  router.get('/:sessionId', async (c) => {
    const { userId } = c.get('auth');
    const session = await getSessionById(userId, db.db, c.req.param('sessionId'));
    if (!session) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }
    return c.json({ session });
  });

  router.get('/:sessionId/map', async (c) => {
    const { userId } = c.get('auth');
    const sessionId = c.req.param('sessionId');
    const session = await getSessionById(userId, db.db, sessionId);
    if (!session) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }
    const [nodes, links, nodeSources] = await Promise.all([
      listNodesBySession(userId, db.db, sessionId),
      listLinksBySession(userId, db.db, sessionId),
      listNodeSourcesBySession(userId, db.db, sessionId),
    ]);
    const sourceDocIdsByNode = new Map<string, Set<string>>();
    for (const src of nodeSources) {
      let set = sourceDocIdsByNode.get(src.node_id);
      if (!set) {
        set = new Set<string>();
        sourceDocIdsByNode.set(src.node_id, set);
      }
      set.add(src.document_id);
    }
    const enrichedNodes = nodes.map((node) => {
      const set = sourceDocIdsByNode.get(node.id);
      const docIds = set ? new Set(set) : new Set<string>();
      if (node.source_doc_id) {
        docIds.add(node.source_doc_id);
      }
      return {
        ...node,
        source_doc_ids: Array.from(docIds),
      };
    });
    return c.json({ nodes: enrichedNodes, links });
  });

  router.patch('/:sessionId', async (c) => {
    const raw: unknown = await c.req.json().catch(() => null);
    const parsed = sessionTitleBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Judul sesi tidak valid' }, 400);
    }

    const { userId } = c.get('auth');
    const updated = await renameSession(userId, db.db, c.req.param('sessionId'), parsed.data.title);
    if (!updated) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }
    return c.json({ session: updated });
  });

  router.delete('/:sessionId', async (c) => {
    const { userId } = c.get('auth');
    const sessionId = c.req.param('sessionId');

    const [docs, pendingList] = await Promise.all([
      listDocumentsBySession(userId, db.db, sessionId),
      listPendingUploadsBySession(userId, db.db, sessionId),
    ]);
    const deleted = await deleteSession(userId, db.db, sessionId);
    if (!deleted) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }

    for (const pending of pendingList) {
      if (pending.status === 'pending' && pending.usage_log_id) {
        await refundUsageReservation(db.db, pending.usage_log_id).catch(() => {});
      }
    }

    const storageTargets = [
      ...docs.map((doc) => ({ id: doc.id, path: doc.storage_path })),
      ...pendingList
        .filter((p) => p.object_deleted_at === null && p.status !== 'finalized')
        .map((p) => ({ id: p.id, path: p.storage_path })),
    ];

    // Bersihkan juga artefak cache potongan teks jika ada (best-effort)
    await Promise.allSettled(docs.map((doc) => storage.delete(`${doc.storage_path}.chunks.json`)));

    const results = await Promise.allSettled(
      storageTargets.map((target) => storage.delete(target.path)),
    );
    const failedDeletes = results
      .map((res, idx) => ({ res, target: storageTargets[idx] }))
      .filter((item) => item.res.status === 'rejected');

    if (failedDeletes.length > 0) {
      console.warn('Sebagian berkas gagal dihapus dari penyimpanan saat hapus sesi:', {
        sessionId,
        failedCount: failedDeletes.length,
        documentIds: failedDeletes.map((item) => item.target?.id),
      });
    }
    return c.json({ ok: true });
  });

  return router;
}
