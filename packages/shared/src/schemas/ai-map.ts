import { z } from 'zod';

export const MAX_NODES_PER_DOCUMENT = 60;
export const MAX_LABEL_WORDS = 6;
export const MAX_LABEL_CHARS = 60;
export const MAX_DETAIL_CHARS = 400;

export function countWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return 0;
  }
  return trimmed.split(/\s+/).length;
}

export const nodeLabelSchema = z
  .string()
  .trim()
  .min(1, 'Label tidak boleh kosong')
  .max(MAX_LABEL_CHARS, `Label maksimal ${MAX_LABEL_CHARS} karakter`)
  .refine((val) => {
    const words = countWords(val);
    return words >= 1 && words <= MAX_LABEL_WORDS;
  }, `Label harus terdiri dari 1-${MAX_LABEL_WORDS} kata`);

export const nodeDetailSchema = z
  .string()
  .trim()
  .min(1, 'Detail tidak boleh kosong')
  .max(MAX_DETAIL_CHARS, `Detail maksimal ${MAX_DETAIL_CHARS} karakter`);

export const nodeSourceSchema = z.object({
  page: z.number().int().min(1, 'Nomor halaman sumber minimal 1'),
});

export const aiMapNodeSchema = z.object({
  temp_id: z.string().trim().min(1),
  parent_temp_id: z.string().trim().min(1).nullable(),
  label: nodeLabelSchema,
  detail: nodeDetailSchema,
  source: nodeSourceSchema,
});
export type AiMapNode = z.infer<typeof aiMapNodeSchema>;

export const aiMapLinkSchema = z.object({
  from: z.string().trim().min(1),
  to: z.string().trim().min(1),
  label: z.string().trim().min(1).max(MAX_LABEL_CHARS),
});
export type AiMapLink = z.infer<typeof aiMapLinkSchema>;

export const aiMapOutputSchema = z
  .object({
    nodes: z
      .array(aiMapNodeSchema)
      .min(1, 'Peta minimal memiliki 1 simpul')
      .max(MAX_NODES_PER_DOCUMENT, `Maksimal ${MAX_NODES_PER_DOCUMENT} simpul per dokumen`),
    links: z.array(aiMapLinkSchema),
  })
  .superRefine((data, ctx) => {
    const nodeIds = new Set<string>();
    const parentById = new Map<string, string | null>();
    let rootCount = 0;

    data.nodes.forEach((node, index) => {
      if (nodeIds.has(node.temp_id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['nodes', index, 'temp_id'],
          message: `Duplikat temp_id: ${node.temp_id}`,
        });
      }
      nodeIds.add(node.temp_id);
      parentById.set(node.temp_id, node.parent_temp_id);

      if (node.parent_temp_id === null) {
        rootCount += 1;
      } else if (node.parent_temp_id === node.temp_id) {
        ctx.addIssue({
          code: 'custom',
          path: ['nodes', index, 'parent_temp_id'],
          message: 'Simpul tidak boleh menjadi induk dirinya sendiri',
        });
      }
    });

    if (rootCount !== 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['nodes'],
        message: `Peta harus memiliki tepat 1 root, ditemukan ${rootCount}`,
      });
    }

    // Validasi referensi parent_temp_id & deteksi siklus pada pohon hierarki
    data.nodes.forEach((node, index) => {
      if (node.parent_temp_id !== null && !nodeIds.has(node.parent_temp_id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['nodes', index, 'parent_temp_id'],
          message: `parent_temp_id tidak ditemukan: ${node.parent_temp_id}`,
        });
        return;
      }

      const visited = new Set<string>([node.temp_id]);
      let current = node.parent_temp_id;
      while (current !== null) {
        if (visited.has(current)) {
          ctx.addIssue({
            code: 'custom',
            path: ['nodes', index, 'parent_temp_id'],
            message: `Terdeteksi siklus pada hierarki simpul: ${node.temp_id}`,
          });
          break;
        }
        visited.add(current);
        current = parentById.get(current) ?? null;
      }
    });

    // Validasi links: from/to harus valid dan bukan self-loop (cross-link diizinkan)
    data.links.forEach((link, index) => {
      if (!nodeIds.has(link.from)) {
        ctx.addIssue({
          code: 'custom',
          path: ['links', index, 'from'],
          message: `ID asal link tidak ditemukan: ${link.from}`,
        });
      }
      if (!nodeIds.has(link.to)) {
        ctx.addIssue({
          code: 'custom',
          path: ['links', index, 'to'],
          message: `ID tujuan link tidak ditemukan: ${link.to}`,
        });
      }
      if (link.from === link.to) {
        ctx.addIssue({
          code: 'custom',
          path: ['links', index],
          message: 'Link tidak boleh menghubungkan simpul ke dirinya sendiri',
        });
      }
    });
  });

export type AiMapOutput = z.infer<typeof aiMapOutputSchema>;

export function getAiMapJsonSchema() {
  return z.toJSONSchema(aiMapOutputSchema);
}
