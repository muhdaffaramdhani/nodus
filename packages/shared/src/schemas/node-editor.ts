import { z } from 'zod';
import { MAX_DETAIL_CHARS, MAX_LABEL_CHARS, nodeLabelSchema } from './ai-map.js';

export const MAX_MANUAL_NODES_PER_MAP = 200;
export const MAX_HISTORY_STEPS = 50;
export const MAX_SNAPSHOT_NODES = 250;
export const MIN_NODE_POS = -50000;
export const MAX_NODE_POS = 50000;

export const opIdSchema = z.string().uuid('op_id harus berupa UUID yang valid');

export const manualNodeDetailSchema = z
  .string()
  .trim()
  .max(MAX_DETAIL_CHARS, `Detail maksimal ${MAX_DETAIL_CHARS} karakter`);

export const createNodeRequestSchema = z.object({
  id: z.string().trim().min(1).optional(),
  op_id: opIdSchema.optional(),
  parent_id: z.string().trim().min(1, 'Simpul induk wajib dipilih'),
  label: nodeLabelSchema,
  detail: manualNodeDetailSchema.optional().default(''),
  source_doc_id: z.string().trim().min(1).nullable().optional(),
  source_page: z.number().int().min(1).nullable().optional(),
  edited_by_user: z.boolean().optional(),
  pos_x: z.number().finite().min(MIN_NODE_POS).max(MAX_NODE_POS).optional(),
  pos_y: z.number().finite().min(MIN_NODE_POS).max(MAX_NODE_POS).optional(),
});
export type CreateNodeRequest = z.infer<typeof createNodeRequestSchema>;

export const updateNodeRequestSchema = z
  .object({
    label: nodeLabelSchema.optional(),
    detail: manualNodeDetailSchema.optional(),
    edited_by_user: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.label !== undefined || data.detail !== undefined || data.edited_by_user !== undefined,
    {
      message: 'Minimal satu field (label, detail, atau edited_by_user) harus diisi',
    },
  );
export type UpdateNodeRequest = z.infer<typeof updateNodeRequestSchema>;

export const deleteNodePreviewResponseSchema = z.object({
  node_id: z.string().trim().min(1),
  label: z.string().trim().min(1),
  descendant_count: z.number().int().min(0),
  edited_descendant_count: z.number().int().min(0),
});
export type DeleteNodePreviewResponse = z.infer<typeof deleteNodePreviewResponseSchema>;

export const deleteNodeResponseSchema = z.object({
  ok: z.literal(true),
  deleted_node_ids: z.array(z.string()),
  deletion_id: z.string().optional(),
});
export type DeleteNodeResponse = z.infer<typeof deleteNodeResponseSchema>;

export const deletedSubtreeSnapshotNodeSchema = z.object({
  id: z.string().trim().min(1),
  parent_id: z.string().trim().min(1).nullable(),
  label: z.string().trim().min(1).max(MAX_LABEL_CHARS),
  detail: z.string().max(MAX_DETAIL_CHARS),
  level: z.number().int().min(0),
  source_doc_id: z.string().trim().min(1).nullable(),
  source_page: z.number().int().min(1).nullable(),
  edited_by_user: z.boolean(),
  pos_x: z.number().finite(),
  pos_y: z.number().finite(),
});

export const deletedSubtreeSnapshotLinkSchema = z.object({
  id: z.string().trim().min(1),
  from_node: z.string().trim().min(1),
  to_node: z.string().trim().min(1),
  label: z.string().trim().min(1).max(MAX_LABEL_CHARS),
});

export const deletedSubtreeSnapshotSourceSchema = z.object({
  id: z.string().trim().min(1),
  node_id: z.string().trim().min(1),
  document_id: z.string().trim().min(1),
  page: z.number().int().min(1),
});

export const deletedSubtreeSnapshotSchema = z.object({
  nodes: z.array(deletedSubtreeSnapshotNodeSchema).min(1).max(MAX_SNAPSHOT_NODES),
  links: z.array(deletedSubtreeSnapshotLinkSchema).max(MAX_SNAPSHOT_NODES * 4),
  node_sources: z.array(deletedSubtreeSnapshotSourceSchema).max(MAX_SNAPSHOT_NODES * 4),
});
export type DeletedSubtreeSnapshot = z.infer<typeof deletedSubtreeSnapshotSchema>;

export const restoreSubtreeRequestSchema = z.object({
  deletion_id: z.string().uuid('deletion_id harus berupa UUID yang valid'),
  op_id: opIdSchema,
});
export type RestoreSubtreeRequest = z.infer<typeof restoreSubtreeRequestSchema>;

export const restoreSubtreeResponseSchema = z.object({
  ok: z.literal(true),
  restored_node_ids: z.array(z.string()),
  skipped_source_count: z.number().int().min(0),
  warning: z.string().optional(),
});
export type RestoreSubtreeResponse = z.infer<typeof restoreSubtreeResponseSchema>;

export const batchPositionsRequestSchema = z.object({
  positions: z
    .array(
      z.object({
        id: z.string().trim().min(1),
        pos_x: z.number().finite().min(MIN_NODE_POS).max(MAX_NODE_POS),
        pos_y: z.number().finite().min(MIN_NODE_POS).max(MAX_NODE_POS),
      }),
    )
    .min(1)
    .max(MAX_SNAPSHOT_NODES),
});
export type BatchPositionsRequest = z.infer<typeof batchPositionsRequestSchema>;

export const moveNodePositionSchema = z.object({
  pos_x: z.number().finite().min(MIN_NODE_POS).max(MAX_NODE_POS),
  pos_y: z.number().finite().min(MIN_NODE_POS).max(MAX_NODE_POS),
});
export type MoveNodePositionRequest = z.infer<typeof moveNodePositionSchema>;

export const resetLayoutResponseSchema = z.object({
  ok: z.literal(true),
  reset_count: z.number().int().min(0),
});
export type ResetLayoutResponse = z.infer<typeof resetLayoutResponseSchema>;

export const createLinkRequestSchema = z
  .object({
    id: z.string().trim().min(1).optional(),
    op_id: opIdSchema.optional(),
    from_node: z.string().trim().min(1, 'Simpul asal wajib dipilih'),
    to_node: z.string().trim().min(1, 'Simpul tujuan wajib dipilih'),
    label: z
      .string()
      .trim()
      .min(1, 'Label hubungan tidak boleh kosong')
      .max(MAX_LABEL_CHARS, `Label hubungan maksimal ${MAX_LABEL_CHARS} karakter`),
  })
  .refine((data) => data.from_node !== data.to_node, {
    message: 'Tidak dapat membuat hubungan ke simpul yang sama',
  });
export type CreateLinkRequest = z.infer<typeof createLinkRequestSchema>;

export const deleteLinkResponseSchema = z.object({
  ok: z.literal(true),
});
export type DeleteLinkResponse = z.infer<typeof deleteLinkResponseSchema>;
