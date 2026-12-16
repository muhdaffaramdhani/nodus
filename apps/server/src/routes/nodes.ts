import { createNodeRequestSchema, updateNodeRequestSchema } from '@nodus/shared';
import { Hono } from 'hono';
import type { DatabaseContext } from '../db/index.js';
import type { AppVariables } from '../middleware/auth.js';
import {
  createManualNodeInTransaction,
  deleteNodeSubtreeInTransaction,
  getDeleteNodePreviewInDb,
  updateNodeByUser,
} from '../repositories/index.js';

export interface NodesRouterDeps {
  db: DatabaseContext;
}

export function createNodesRouter({ db }: NodesRouterDeps) {
  const router = new Hono<{ Variables: AppVariables }>();

  router.post('/sessions/:sessionId/nodes', async (c) => {
    const { userId } = c.get('auth');
    const sessionId = c.req.param('sessionId');
    const rawBody = await c.req.json().catch(() => null);
    const parsed = createNodeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Data simpul tidak valid.' }, 400);
    }

    const result = await createManualNodeInTransaction(userId, db.db, {
      sessionId,
      parentId: parsed.data.parent_id,
      label: parsed.data.label,
      detail: parsed.data.detail,
    });

    if (result.kind === 'session_not_found') {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }
    if (result.kind === 'parent_not_found') {
      return c.json({ error: 'Simpul induk tidak ditemukan di sesi ini' }, 404);
    }
    if (result.kind === 'limit_reached') {
      return c.json(
        {
          error: `Batas penambahan manual tercapai (${result.currentCount} dari maksimal ${result.limit} simpul per peta).`,
        },
        400,
      );
    }

    return c.json({ node: result.node }, 201);
  });

  router.patch('/nodes/:nodeId', async (c) => {
    const { userId } = c.get('auth');
    const nodeId = c.req.param('nodeId');
    const rawBody = await c.req.json().catch(() => null);
    const parsed = updateNodeRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'Pembaruan simpul tidak valid.' },
        400,
      );
    }

    const updated = await updateNodeByUser(userId, db.db, {
      nodeId,
      label: parsed.data.label,
      detail: parsed.data.detail,
    });
    if (!updated) {
      return c.json({ error: 'Simpul tidak ditemukan' }, 404);
    }

    return c.json({ node: updated });
  });

  router.get('/nodes/:nodeId/delete-preview', async (c) => {
    const { userId } = c.get('auth');
    const nodeId = c.req.param('nodeId');

    const result = await getDeleteNodePreviewInDb(userId, db.db, nodeId);
    if (result.kind === 'not_found') {
      return c.json({ error: 'Simpul tidak ditemukan' }, 404);
    }
    if (result.kind === 'is_root') {
      return c.json({ error: 'Simpul akar peta tidak dapat dihapus.' }, 400);
    }

    return c.json(result.preview);
  });

  router.delete('/nodes/:nodeId', async (c) => {
    const { userId } = c.get('auth');
    const nodeId = c.req.param('nodeId');

    const result = await deleteNodeSubtreeInTransaction(userId, db.db, nodeId);
    if (result.kind === 'not_found') {
      return c.json({ error: 'Simpul tidak ditemukan' }, 404);
    }
    if (result.kind === 'is_root') {
      return c.json({ error: 'Simpul akar peta tidak dapat dihapus.' }, 400);
    }

    return c.json({ ok: true, deleted_node_ids: result.deletedNodeIds });
  });

  return router;
}
