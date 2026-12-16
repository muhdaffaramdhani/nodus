import { z } from 'zod';
import { MAX_DETAIL_CHARS, nodeLabelSchema } from './ai-map.js';

export const MAX_MANUAL_NODES_PER_MAP = 200;

export const manualNodeDetailSchema = z
  .string()
  .trim()
  .max(MAX_DETAIL_CHARS, `Detail maksimal ${MAX_DETAIL_CHARS} karakter`);

export const createNodeRequestSchema = z.object({
  parent_id: z.string().trim().min(1, 'Simpul induk wajib dipilih'),
  label: nodeLabelSchema,
  detail: manualNodeDetailSchema.optional().default(''),
});
export type CreateNodeRequest = z.infer<typeof createNodeRequestSchema>;

export const updateNodeRequestSchema = z
  .object({
    label: nodeLabelSchema.optional(),
    detail: manualNodeDetailSchema.optional(),
  })
  .refine((data) => data.label !== undefined || data.detail !== undefined, {
    message: 'Minimal satu field (label atau detail) harus diisi',
  });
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
});
export type DeleteNodeResponse = z.infer<typeof deleteNodeResponseSchema>;
