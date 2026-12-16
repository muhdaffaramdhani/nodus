import {
  MAP_EXPORT_FORMAT,
  MAP_EXPORT_VERSION,
  MAX_IMPORT_TITLE_CHARS,
  mapExportSchema,
  type MapExportPayload,
} from '@nodus/shared';
import {
  NODE_HEIGHT,
  NODE_WIDTH,
  layoutGraphLeftToRight,
  type LayoutInput,
  type RawMapNode,
} from './layout';
import { formatSourceCitation, type SourceDocumentInfo } from './node-details';

const SVG_FONT_FAMILY = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const SVG_PADDING = 40;
const MAX_CANVAS_DIM = 8192;
const MAX_CANVAS_AREA = 16_000_000;
const MIN_EXPORT_SCALE = 0.25;

// Token warna konkret (selaras dengan tokens.css light theme)
const EXPORT_COLORS = {
  bg: '#f8fafc',
  surface: '#ffffff',
  border: '#cbd5e1',
  edgeTree: '#94a3b8',
  edgeLink: '#14b8a6',
  rootBg: '#0f766e',
  rootBorder: '#115e59',
  rootText: '#ffffff',
  textPrimary: '#0f172a',
  textSecondary: '#475569',
  accentLevel1: '#14b8a6',
  accentDeep: '#0ea5e9',
} as const;

export function escapeXmlText(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function sanitizeExportFileName(title: string): string {
  const cleaned = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s-_]/g, '')
    .replace(/[\s_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return cleaned.length > 0 ? cleaned : 'peta-nodus';
}

export function wrapLabelLines(label: string, maxCharsPerLine = 22, maxLines = 2): string[] {
  const words = label.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return [''];
  }

  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) {
        lines.push(current);
        current = word;
      } else {
        lines.push(`${word.slice(0, Math.max(1, maxCharsPerLine - 1))}…`);
        current = '';
      }
      if (lines.length === maxLines) {
        break;
      }
    }
  }

  if (current && lines.length < maxLines) {
    lines.push(current);
  } else if (current && lines.length === maxLines) {
    const last = lines[maxLines - 1] ?? '';
    if (!last.endsWith('…')) {
      lines[maxLines - 1] = `${last.slice(0, Math.max(1, maxCharsPerLine - 1))}…`;
    }
  }

  return lines.slice(0, maxLines);
}

export function buildExportJson(sessionTitle: string, input: LayoutInput): MapExportPayload {
  const safeTitle = (sessionTitle.trim() || 'Peta Konsep Nodus').slice(0, MAX_IMPORT_TITLE_CHARS);
  const payload: MapExportPayload = {
    format: MAP_EXPORT_FORMAT,
    version: MAP_EXPORT_VERSION,
    title: safeTitle,
    exported_at: new Date().toISOString(),
    nodes: input.nodes.map((n) => ({
      id: n.id,
      parent_id: n.parent_id,
      label: n.label,
      detail: n.detail ?? '',
      level: n.level,
      pos_x: n.pos_x ?? 0,
      pos_y: n.pos_y ?? 0,
    })),
    links: (input.links ?? []).map((l) => ({
      from_node: l.from_node,
      to_node: l.to_node,
      label: l.label,
    })),
  };

  return mapExportSchema.parse(payload);
}

export function buildMapSvg(
  sessionTitle: string,
  input: LayoutInput,
): { svg: string; width: number; height: number } {
  // Ekspor seluruh peta tanpa filter collapse/sorotan/seleksi/badge "Baru"
  const layout = layoutGraphLeftToRight(input);
  const posById = new Map(layout.nodes.map((n) => [n.id, n.position]));

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const n of layout.nodes) {
    minX = Math.min(minX, n.position.x);
    minY = Math.min(minY, n.position.y);
    maxX = Math.max(maxX, n.position.x + NODE_WIDTH);
    maxY = Math.max(maxY, n.position.y + NODE_HEIGHT);
  }

  if (!Number.isFinite(minX)) {
    minX = 0;
    minY = 0;
    maxX = NODE_WIDTH;
    maxY = NODE_HEIGHT;
  }

  const offsetX = SVG_PADDING - minX;
  const offsetY = SVG_PADDING - minY;
  const width = Math.max(320, Math.round(maxX - minX + SVG_PADDING * 2));
  const height = Math.max(240, Math.round(maxY - minY + SVG_PADDING * 2));

  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family='${SVG_FONT_FAMILY}'>`,
    `<title>${escapeXmlText(sessionTitle)}</title>`,
    `<rect width="${width}" height="${height}" fill="${EXPORT_COLORS.bg}" />`,
  ];

  // Garis hierarki (solid)
  for (const node of input.nodes) {
    if (!node.parent_id) {
      continue;
    }
    const parentPos = posById.get(node.parent_id);
    const childPos = posById.get(node.id);
    if (!parentPos || !childPos) {
      continue;
    }
    const x1 = parentPos.x + offsetX + NODE_WIDTH;
    const y1 = parentPos.y + offsetY + NODE_HEIGHT / 2;
    const x2 = childPos.x + offsetX;
    const y2 = childPos.y + offsetY + NODE_HEIGHT / 2;
    const mx = Math.round((x1 + x2) / 2);
    parts.push(
      `<path d="M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="${EXPORT_COLORS.edgeTree}" stroke-width="1.5" />`,
    );
  }

  // Garis hubungan lintas-cabang (putus-putus + label)
  for (const link of input.links ?? []) {
    const fromPos = posById.get(link.from_node);
    const toPos = posById.get(link.to_node);
    if (!fromPos || !toPos) {
      continue;
    }
    const x1 = fromPos.x + offsetX + NODE_WIDTH;
    const y1 = fromPos.y + offsetY + NODE_HEIGHT / 2;
    const x2 = toPos.x + offsetX;
    const y2 = toPos.y + offsetY + NODE_HEIGHT / 2;
    const mx = Math.round((x1 + x2) / 2);
    const my = Math.round((y1 + y2) / 2) - 6;
    parts.push(
      `<path d="M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}" fill="none" stroke="${EXPORT_COLORS.edgeLink}" stroke-width="1.5" stroke-dasharray="6 4" />`,
    );
    parts.push(
      `<text x="${mx}" y="${my}" text-anchor="middle" font-size="11" font-weight="500" fill="${EXPORT_COLORS.textSecondary}">${escapeXmlText(link.label)}</text>`,
    );
  }

  // Simpul peta
  for (const flowNode of layout.nodes) {
    const x = flowNode.position.x + offsetX;
    const y = flowNode.position.y + offsetY;
    const isRoot = flowNode.data.level === 0;
    const isLevel1 = flowNode.data.level === 1;
    const fill = isRoot ? EXPORT_COLORS.rootBg : EXPORT_COLORS.surface;
    const stroke = isRoot ? EXPORT_COLORS.rootBorder : EXPORT_COLORS.border;
    const textFill = isRoot ? EXPORT_COLORS.rootText : EXPORT_COLORS.textPrimary;

    parts.push(
      `<rect x="${x}" y="${y}" width="${NODE_WIDTH}" height="${NODE_HEIGHT}" rx="8" ry="8" fill="${fill}" stroke="${stroke}" stroke-width="1.5" />`,
    );

    if (!isRoot) {
      const accent = isLevel1 ? EXPORT_COLORS.accentLevel1 : EXPORT_COLORS.accentDeep;
      parts.push(
        `<rect x="${x + 1}" y="${y + 8}" width="4" height="${NODE_HEIGHT - 16}" rx="2" fill="${accent}" />`,
      );
    }

    const lines = wrapLabelLines(flowNode.data.label);
    const lineHeight = 18;
    const startY =
      lines.length === 1 ? y + NODE_HEIGHT / 2 + 5 : y + NODE_HEIGHT / 2 - lineHeight / 2 + 5;

    lines.forEach((line, idx) => {
      parts.push(
        `<text x="${x + 14}" y="${startY + idx * lineHeight}" font-size="13" font-weight="600" fill="${textFill}">${escapeXmlText(line)}</text>`,
      );
    });
  }

  parts.push('</svg>');
  return { svg: parts.join(''), width, height };
}

export function computePngExportScale(width: number, height: number): number | null {
  let scale = 2;
  if (width * scale > MAX_CANVAS_DIM || height * scale > MAX_CANVAS_DIM) {
    scale = Math.min(scale, MAX_CANVAS_DIM / width, MAX_CANVAS_DIM / height);
  }
  const area = width * scale * (height * scale);
  if (area > MAX_CANVAS_AREA) {
    scale = Math.min(scale, Math.sqrt(MAX_CANVAS_AREA / (width * height)));
  }
  if (!Number.isFinite(scale) || scale < MIN_EXPORT_SCALE) {
    return null;
  }
  return scale;
}

export async function exportSvgToPngBlob(
  svg: string,
  width: number,
  height: number,
): Promise<Blob> {
  const scale = computePngExportScale(width, height);
  if (scale === null) {
    throw new Error(
      'Ukuran peta terlalu besar untuk diekspor sebagai PNG. Gunakan format SVG atau JSON.',
    );
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(width * scale));
  canvas.height = Math.max(1, Math.floor(height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser tidak mendukung kanvas 2D untuk ekspor PNG.');
  }

  const svgBlob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Gagal merender gambar SVG ke PNG.'));
      image.src = url;
    });

    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);

    const pngBlob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    });
    if (!pngBlob) {
      throw new Error('Gagal menghasilkan berkas PNG.');
    }
    return pngBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function triggerFileDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function escapeMarkdownText(text: string): string {
  return text
    .replace(/\r?\n+/g, ' ')
    .replace(/([\\`*_{}[\]()#+\-!|>])/g, '\\$1')
    .trim();
}

export interface MarkdownDocumentMeta extends SourceDocumentInfo {
  id: string;
}

export function buildMapMarkdown(params: {
  sessionTitle: string;
  mapData: LayoutInput;
  documents?: readonly MarkdownDocumentMeta[];
}): string {
  const { sessionTitle, mapData, documents = [] } = params;
  const docById = new Map(documents.map((d) => [d.id, d]));
  const nodeById = new Map(mapData.nodes.map((n) => [n.id, n]));
  const childrenByParent = new Map<string | null, RawMapNode[]>();

  for (const node of mapData.nodes) {
    const bucket = childrenByParent.get(node.parent_id);
    if (bucket) {
      bucket.push(node);
    } else {
      childrenByParent.set(node.parent_id, [node]);
    }
  }

  const lines: string[] = [
    `# ${escapeMarkdownText(sessionTitle.trim() || 'Peta Konsep Nodus')}`,
    '',
  ];
  const visited = new Set<string>();

  const renderSubtree = (node: RawMapNode, depth: number) => {
    if (visited.has(node.id)) {
      return;
    }
    visited.add(node.id);

    const indent = '  '.repeat(depth);
    const labelEscaped = escapeMarkdownText(node.label);
    const detailEscaped = node.detail?.trim() ? ` — ${escapeMarkdownText(node.detail)}` : '';
    const sourceText =
      node.source_doc_id == null && node.source_page == null
        ? 'dibuat manual'
        : formatSourceCitation(
            node.source_doc_id ? docById.get(node.source_doc_id) : undefined,
            node.source_page,
          );

    lines.push(
      `${indent}- **${labelEscaped}**${detailEscaped} *(Sumber: ${escapeMarkdownText(sourceText)})*`,
    );

    for (const child of childrenByParent.get(node.id) ?? []) {
      renderSubtree(child, depth + 1);
    }
  };

  for (const root of childrenByParent.get(null) ?? []) {
    renderSubtree(root, 0);
  }

  const crossLinks = mapData.links ?? [];
  if (crossLinks.length > 0) {
    lines.push('', '## Hubungan Lintas-Cabang', '');
    for (const link of crossLinks) {
      const fromLabel = nodeById.get(link.from_node)?.label ?? 'Simpul';
      const toLabel = nodeById.get(link.to_node)?.label ?? 'Simpul';
      lines.push(
        `- ${escapeMarkdownText(fromLabel)} → ${escapeMarkdownText(toLabel)} (${escapeMarkdownText(link.label)})`,
      );
    }
  }

  return `${lines.join('\n')}\n`;
}
