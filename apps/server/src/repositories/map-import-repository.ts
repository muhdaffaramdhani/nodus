import { randomUUID } from 'node:crypto';
import type { ImportMapResponse, MapExportPayload } from '@nodus/shared';
import type { AppDatabase } from '../db/index.js';
import { links, nodes, sessions } from '../db/schema.js';

export async function importSessionFromJsonInTransaction(
  userId: string,
  db: AppDatabase,
  payload: MapExportPayload,
): Promise<
  ImportMapResponse & {
    session: ImportMapResponse['session'] & { document_count: number; node_count: number };
  }
> {
  return db.transaction(async (tx) => {
    const newSessionId = randomUUID();
    const insertedSessions = await tx
      .insert(sessions)
      .values({
        id: newSessionId,
        user_id: userId,
        title: payload.title,
      })
      .returning();

    const session = insertedSessions[0];
    if (!session) {
      throw new Error('Gagal membuat sesi impor');
    }

    const idMap = new Map<string, string>();
    for (const node of payload.nodes) {
      idMap.set(node.id, randomUUID());
    }

    // Hitung ulang level dari akar agar hierarki selalu konsisten
    const childrenByOldParent = new Map<string | null, typeof payload.nodes>();
    for (const node of payload.nodes) {
      const list = childrenByOldParent.get(node.parent_id);
      if (list) {
        list.push(node);
      } else {
        childrenByOldParent.set(node.parent_id, [node]);
      }
    }

    const levelByOldId = new Map<string, number>();
    const queue: Array<{ oldId: string; level: number }> = [];
    for (const root of childrenByOldParent.get(null) ?? []) {
      queue.push({ oldId: root.id, level: 0 });
    }
    while (queue.length > 0) {
      const current = queue.shift();
      if (!current || levelByOldId.has(current.oldId)) {
        continue;
      }
      levelByOldId.set(current.oldId, current.level);
      for (const child of childrenByOldParent.get(current.oldId) ?? []) {
        queue.push({ oldId: child.id, level: current.level + 1 });
      }
    }

    await tx.insert(nodes).values(
      payload.nodes.map((n) => ({
        id: idMap.get(n.id) ?? randomUUID(),
        user_id: userId,
        session_id: newSessionId,
        parent_id: n.parent_id ? (idMap.get(n.parent_id) ?? null) : null,
        label: n.label,
        detail: n.detail,
        level: levelByOldId.get(n.id) ?? n.level,
        source_doc_id: null,
        source_page: null,
        edited_by_user: true,
        pos_x: n.pos_x,
        pos_y: n.pos_y,
      })),
    );

    if (payload.links.length > 0) {
      await tx.insert(links).values(
        payload.links.map((l) => ({
          id: randomUUID(),
          user_id: userId,
          session_id: newSessionId,
          from_node: idMap.get(l.from_node) ?? l.from_node,
          to_node: idMap.get(l.to_node) ?? l.to_node,
          label: l.label,
        })),
      );
    }

    return {
      session: {
        id: session.id,
        user_id: session.user_id,
        title: session.title,
        created_at: session.created_at.toISOString(),
        document_count: 0,
        node_count: payload.nodes.length,
      },
      imported_nodes_count: payload.nodes.length,
      imported_links_count: payload.links.length,
    };
  });
}
