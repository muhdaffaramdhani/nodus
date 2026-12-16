import { z } from 'zod';
import { MAX_LABEL_CHARS, nodeLabelSchema } from './ai-map.js';
import { sessionSchema } from './domain.js';
import {
  MAX_MANUAL_NODES_PER_MAP,
  MAX_NODE_POS,
  MIN_NODE_POS,
  manualNodeDetailSchema,
} from './node-editor.js';

export const MAP_EXPORT_FORMAT = 'nodus-map' as const;
export const MAP_EXPORT_VERSION = 1 as const;
export const MAX_IMPORT_JSON_BYTES = 2 * 1024 * 1024;
export const MAX_IMPORT_LINKS = 1000;
export const MAX_IMPORT_TITLE_CHARS = 120;

export const exportMapNodeSchema = z.object({
  id: z.string().trim().min(1, 'ID simpul tidak boleh kosong'),
  parent_id: z.string().trim().min(1).nullable(),
  label: nodeLabelSchema,
  detail: manualNodeDetailSchema.default(''),
  level: z.number().int().min(0),
  pos_x: z.number().finite().min(MIN_NODE_POS).max(MAX_NODE_POS).default(0),
  pos_y: z.number().finite().min(MIN_NODE_POS).max(MAX_NODE_POS).default(0),
});
export type ExportMapNode = z.infer<typeof exportMapNodeSchema>;

export const exportMapLinkSchema = z.object({
  from_node: z.string().trim().min(1),
  to_node: z.string().trim().min(1),
  label: z
    .string()
    .trim()
    .min(1, 'Label hubungan tidak boleh kosong')
    .max(MAX_LABEL_CHARS, `Label hubungan maksimal ${MAX_LABEL_CHARS} karakter`),
});
export type ExportMapLink = z.infer<typeof exportMapLinkSchema>;

export const mapExportSchema = z.object({
  format: z.literal(MAP_EXPORT_FORMAT),
  version: z.literal(MAP_EXPORT_VERSION),
  title: z
    .string()
    .trim()
    .min(1, 'Judul sesi tidak boleh kosong')
    .max(MAX_IMPORT_TITLE_CHARS, `Judul sesi maksimal ${MAX_IMPORT_TITLE_CHARS} karakter`),
  exported_at: z.iso.datetime().optional(),
  nodes: z
    .array(exportMapNodeSchema)
    .min(1, 'Peta harus memiliki minimal 1 simpul')
    .max(
      MAX_MANUAL_NODES_PER_MAP,
      `Jumlah simpul melebihi batas maksimal ${MAX_MANUAL_NODES_PER_MAP} simpul`,
    ),
  links: z
    .array(exportMapLinkSchema)
    .max(MAX_IMPORT_LINKS, `Jumlah hubungan melebihi batas maksimal ${MAX_IMPORT_LINKS}`)
    .default([]),
});
export type MapExportPayload = z.infer<typeof mapExportSchema>;

export const importMapResponseSchema = z.object({
  session: sessionSchema,
  imported_nodes_count: z.number().int().min(1),
  imported_links_count: z.number().int().min(0),
});
export type ImportMapResponse = z.infer<typeof importMapResponseSchema>;

export type MapExportValidationResult =
  | { success: true; data: MapExportPayload }
  | { success: false; code: 'unsupported_version' | 'invalid_structure'; error: string };

export function validateMapExportPayload(input: unknown): MapExportValidationResult {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    return {
      success: false,
      code: 'invalid_structure',
      error: 'Struktur berkas tidak valid: harus berupa objek JSON peta Nodus.',
    };
  }

  const raw = input as Record<string, unknown>;
  if (raw.format !== MAP_EXPORT_FORMAT || raw.version !== MAP_EXPORT_VERSION) {
    return {
      success: false,
      code: 'unsupported_version',
      error: 'Versi atau format berkas tidak didukung (hanya mendukung nodus-map versi 1).',
    };
  }

  const parsed = mapExportSchema.safeParse(input);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return {
      success: false,
      code: 'invalid_structure',
      error: first ? `${first.path.join('.')}: ${first.message}` : 'Struktur peta tidak valid.',
    };
  }

  const data = parsed.data;
  const nodeById = new Map<string, ExportMapNode>();
  for (const node of data.nodes) {
    if (nodeById.has(node.id)) {
      return {
        success: false,
        code: 'invalid_structure',
        error: `Terdapat ID simpul ganda: ${node.id}`,
      };
    }
    nodeById.set(node.id, node);
  }

  const roots = data.nodes.filter((n) => n.parent_id === null);
  if (roots.length !== 1) {
    return {
      success: false,
      code: 'invalid_structure',
      error: `Peta harus memiliki tepat 1 simpul akar, ditemukan ${roots.length}.`,
    };
  }

  for (const node of data.nodes) {
    if (node.parent_id !== null && !nodeById.has(node.parent_id)) {
      return {
        success: false,
        code: 'invalid_structure',
        error: `Simpul induk tidak ditemukan: ${node.parent_id}`,
      };
    }
    const visited = new Set<string>([node.id]);
    let cur = node.parent_id;
    while (cur !== null) {
      if (visited.has(cur)) {
        return {
          success: false,
          code: 'invalid_structure',
          error: `Terdeteksi siklus pada hierarki simpul: ${node.id}`,
        };
      }
      visited.add(cur);
      cur = nodeById.get(cur)?.parent_id ?? null;
    }
  }

  const seenLinks = new Set<string>();
  for (const link of data.links) {
    const from = nodeById.get(link.from_node);
    const to = nodeById.get(link.to_node);
    if (!from || !to) {
      return {
        success: false,
        code: 'invalid_structure',
        error: 'Hubungan merujuk simpul yang tidak ada di berkas.',
      };
    }
    if (link.from_node === link.to_node) {
      return {
        success: false,
        code: 'invalid_structure',
        error: 'Hubungan tidak boleh menunjuk ke simpul yang sama.',
      };
    }
    if (from.parent_id === to.id || to.parent_id === from.id) {
      return {
        success: false,
        code: 'invalid_structure',
        error: 'Hubungan tidak boleh menduplikasi garis induk-anak.',
      };
    }
    const pairKey = `${link.from_node}->${link.to_node}`;
    if (seenLinks.has(pairKey)) {
      return {
        success: false,
        code: 'invalid_structure',
        error: 'Terdapat hubungan ganda pada berkas.',
      };
    }
    seenLinks.add(pairKey);
  }

  return { success: true, data };
}
