import { z } from 'zod';

export const deletePreviewNodeReasonSchema = z.enum([
  'unique_to_document',
  'merged_multi_source',
  'edited_by_user',
  'retained_as_root',
  'other_document_only',
]);
export type DeletePreviewNodeReason = z.infer<typeof deletePreviewNodeReasonSchema>;

export const deletePreviewNodeItemSchema = z.object({
  id: z.string().trim().min(1),
  label: z.string().trim().min(1),
  reason: deletePreviewNodeReasonSchema,
});
export type DeletePreviewNodeItem = z.infer<typeof deletePreviewNodeItemSchema>;

export const deletePreviewReparentedItemSchema = z.object({
  id: z.string().trim().min(1),
  label: z.string().trim().min(1),
  new_parent_id: z.string().trim().min(1).nullable(),
  new_parent_label: z.string().trim().min(1).nullable(),
});
export type DeletePreviewReparentedItem = z.infer<typeof deletePreviewReparentedItemSchema>;

export const deleteDocumentPreviewResponseSchema = z.object({
  document_id: z.string().trim().min(1),
  file_name: z.string().trim().min(1),
  has_pending_draft: z.boolean(),
  affected_other_drafts_count: z.number().int().min(0),
  nodes_to_delete: z.array(deletePreviewNodeItemSchema),
  nodes_to_retain: z.array(deletePreviewNodeItemSchema),
  nodes_to_reparent: z.array(deletePreviewReparentedItemSchema),
  links_to_delete_count: z.number().int().min(0),
  questions_to_delete_count: z.number().int().min(0),
  extend_detail_caveat: z.boolean(),
});
export type DeleteDocumentPreviewResponse = z.infer<typeof deleteDocumentPreviewResponseSchema>;

export const deleteDocumentResponseSchema = z.object({
  ok: z.literal(true),
  deleted_node_ids: z.array(z.string()),
  retained_node_ids: z.array(z.string()),
  reparented_node_ids: z.array(z.string()),
  deleted_links_count: z.number().int().min(0),
  deleted_questions_count: z.number().int().min(0),
  invalidated_drafts_count: z.number().int().min(0),
});
export type DeleteDocumentResponse = z.infer<typeof deleteDocumentResponseSchema>;
