import {
  createLinkRequestSchema,
  createNodeRequestSchema,
  moveNodePositionSchema,
  updateNodeRequestSchema,
} from '@nodus/shared';
import { Hono } from 'hono';
import type { DatabaseContext } from '../db/index.js';
import type { AppVariables } from '../middleware/auth.js';
import {
  createManualLinkByUser,
  createManualNodeInTransaction,
  deleteLinkByUser,
  deleteNodeSubtreeInTransaction,
  getDeleteNodePreviewInDb,
  resetSessionLayoutByUser,
  updateNodeByUser,
  updateNodePositionByUser,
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

  router.patch('/nodes/:nodeId/position', async (c) => {
    const { userId } = c.get('auth');
    const nodeId = c.req.param('nodeId');
    const rawBody = await c.req.json().catch(() => null);
    const parsed = moveNodePositionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'Koordinat posisi simpul tidak valid.' },
        400,
      );
    }

    const updated = await updateNodePositionByUser(userId, db.db, {
      nodeId,
      pos_x: parsed.data.pos_x,
      pos_y: parsed.data.pos_y,
    });
    if (!updated) {
      return c.json({ error: 'Simpul tidak ditemukan' }, 404);
    }

    return c.json({ node: updated });
  });

  router.post('/sessions/:sessionId/reset-layout', async (c) => {
    const { userId } = c.get('auth');
    const sessionId = c.req.param('sessionId');
    const resetCount = await resetSessionLayoutByUser(userId, db.db, sessionId);
    if (resetCount === null) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }

    return c.json({ ok: true, reset_count: resetCount });
  });

  router.post('/sessions/:sessionId/links', async (c) => {
    const { userId } = c.get('auth');
    const sessionId = c.req.param('sessionId');
    const rawBody = await c.req.json().catch(() => null);
    const parsed = createLinkRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'Data hubungan tidak valid.' },
        400,
      );
    }

    const result = await createManualLinkByUser(userId, db.db, {
      sessionId,
      fromNode: parsed.data.from_node,
      toNode: parsed.data.to_node,
      label: parsed.data.label,
    });

    if (result.kind === 'not_found') {
      return c.json({ error: 'Sesi atau simpul tidak ditemukan' }, 404);
    }
    if (result.kind === 'parent_child_duplicate') {
      return c.json({ error: 'Hubungan ini sudah terwakili oleh garis hierarki induk-anak.' }, 400);
    }
    if (result.kind === 'duplicate') {
      return c.json({ error: 'Hubungan antara kedua simpul ini sudah ada.' }, 409);
    }

    return c.json({ link: result.link }, 201);
  });

  router.delete('/links/:linkId', async (c) => {
    const { userId } = c.get('auth');
    const linkId = c.req.param('linkId');
    const deleted = await deleteLinkByUser(userId, db.db, linkId);
    if (!deleted) {
      return c.json({ error: 'Hubungan tidak ditemukan' }, 404);
    }

    return c.json({ ok: true });
  });

  return router;
}
