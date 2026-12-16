import { z } from 'zod';
import { MAX_LABEL_CHARS, nodeDetailSchema, nodeLabelSchema, nodeSourceSchema } from './ai-map.js';
import { mergeDraftStatusSchema, userIdSchema } from './domain.js';

export const storedNodeSourceSchema = nodeSourceSchema.extend({
  doc_id: z.string().trim().min(1).optional(),
});

export const addNodeOperationSchema = z.object({
  type: z.literal('add_node'),
  temp_id: z.string().trim().min(1),
  parent_id: z.string().trim().min(1),
  label: nodeLabelSchema,
  detail: nodeDetailSchema,
  source: storedNodeSourceSchema,
});

export const addLinkOperationSchema = z.object({
  type: z.literal('add_link'),
  from: z.string().trim().min(1),
  to: z.string().trim().min(1),
  label: z.string().trim().min(1).max(MAX_LABEL_CHARS),
});

export const extendDetailOperationSchema = z.object({
  type: z.literal('extend_detail'),
  node_id: z.string().trim().min(1),
  additional_detail: nodeDetailSchema,
  source: storedNodeSourceSchema.optional(),
});

export const mergeIntoOperationSchema = z.object({
  type: z.literal('merge_into'),
  target_node_id: z.string().trim().min(1),
  additional_detail: nodeDetailSchema.optional(),
  source: storedNodeSourceSchema,
});

export const mergeOperationSchema = z.discriminatedUnion('type', [
  addNodeOperationSchema,
  addLinkOperationSchema,
  extendDetailOperationSchema,
  mergeIntoOperationSchema,
]);
export type MergeOperation = z.infer<typeof mergeOperationSchema>;

export const aiMergeOutputSchema = z.object({
  operations: z.array(mergeOperationSchema),
});
export type AiMergeOutput = z.infer<typeof aiMergeOutputSchema>;

export const mergeDraftSchema = z.object({
  id: z.string().trim().min(1),
  user_id: userIdSchema,
  session_id: z.string().trim().min(1),
  document_id: z.string().trim().min(1),
  operations_json: z.array(mergeOperationSchema),
  status: mergeDraftStatusSchema,
});
export type MergeDraft = z.infer<typeof mergeDraftSchema>;

export const mergeDocumentResponseSchema = z.object({
  draft: mergeDraftSchema.nullable(),
  operations_count: z.number().int().min(0),
  truncated_add_nodes: z.number().int().min(0).default(0),
  message: z.string(),
});
export type MergeDocumentResponse = z.infer<typeof mergeDocumentResponseSchema>;

export const applyMergeRequestSchema = z.object({
  selected_indices: z
    .array(z.number().int().min(0))
    .min(1, 'Pilih minimal 1 operasi untuk diterapkan'),
});
export type ApplyMergeRequest = z.infer<typeof applyMergeRequestSchema>;

export const skippedMergeOperationSchema = z.object({
  index: z.number().int().min(0),
  type: z.string(),
  reason: z.string(),
});
export type SkippedMergeOperation = z.infer<typeof skippedMergeOperationSchema>;

export const applyMergeResponseSchema = z.object({
  draft_id: z.string(),
  status: z.literal('applied'),
  already_applied: z.boolean().default(false),
  applied_count: z.number().int().min(0),
  created_node_ids: z.array(z.string()),
  updated_node_ids: z.array(z.string()),
  skipped_operations: z.array(skippedMergeOperationSchema),
});
export type ApplyMergeResponse = z.infer<typeof applyMergeResponseSchema>;

export interface ExistingNodeRef {
  id: string;
  edited_by_user: boolean;
}

export type ValidationResult<T> = { success: true; data: T } | { success: false; errors: string[] };

export function validateMergeOutput(
  input: unknown,
  existingNodes: readonly ExistingNodeRef[],
): ValidationResult<AiMergeOutput> {
  const parsed = aiMergeOutputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    };
  }

  const existingById = new Map(existingNodes.map((n) => [n.id, n]));
  const newParentByTempId = new Map<string, string>();
  const errors: string[] = [];

  for (const op of parsed.data.operations) {
    if (op.type === 'add_node') {
      if (existingById.has(op.temp_id)) {
        errors.push(`add_node temp_id bertabrakan dengan id simpul yang sudah ada: ${op.temp_id}`);
      } else if (newParentByTempId.has(op.temp_id)) {
        errors.push(`Duplikat temp_id pada add_node: ${op.temp_id}`);
      } else {
        newParentByTempId.set(op.temp_id, op.parent_id);
      }
    }
  }

  const hasValidNodeId = (id: string) => existingById.has(id) || newParentByTempId.has(id);

  for (const op of parsed.data.operations) {
    switch (op.type) {
      case 'add_node': {
        if (!hasValidNodeId(op.parent_id)) {
          errors.push(`add_node parent_id tidak ditemukan: ${op.parent_id}`);
          break;
        }
        if (op.parent_id === op.temp_id) {
          errors.push(`add_node tidak boleh menjadikan dirinya sendiri induk: ${op.temp_id}`);
          break;
        }
        const visited = new Set<string>([op.temp_id]);
        let current: string | undefined = op.parent_id;
        while (current !== undefined && newParentByTempId.has(current)) {
          if (visited.has(current)) {
            errors.push(`Terdeteksi siklus pada add_node: ${op.temp_id}`);
            break;
          }
          visited.add(current);
          current = newParentByTempId.get(current);
        }
        break;
      }
      case 'add_link': {
        if (!hasValidNodeId(op.from)) {
          errors.push(`add_link from tidak ditemukan: ${op.from}`);
        }
        if (!hasValidNodeId(op.to)) {
          errors.push(`add_link to tidak ditemukan: ${op.to}`);
        }
        if (op.from === op.to) {
          errors.push(`add_link tidak boleh self-loop: ${op.from}`);
        }
        break;
      }
      case 'extend_detail': {
        const target = existingById.get(op.node_id);
        if (!target) {
          errors.push(`extend_detail node_id tidak ditemukan: ${op.node_id}`);
        } else if (target.edited_by_user) {
          errors.push(
            `extend_detail ditolak karena simpul ${op.node_id} sudah diedit pengguna (edited_by_user=true)`,
          );
        }
        break;
      }
      case 'merge_into': {
        if (!existingById.has(op.target_node_id)) {
          errors.push(`merge_into target_node_id tidak ditemukan: ${op.target_node_id}`);
        }
        break;
      }
    }
  }

  if (errors.length > 0) {
    return { success: false, errors };
  }

  return { success: true, data: parsed.data };
}

export function getAiMergeJsonSchema() {
  return z.toJSONSchema(aiMergeOutputSchema);
}
