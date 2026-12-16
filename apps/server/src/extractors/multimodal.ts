import { aiMapOutputSchema, getAiMapJsonSchema, type AiMapOutput } from '@nodus/shared';
import type { LlmService, StructuredGenerateResult } from '../llm/index.js';
import { buildMultimodalMapPrompt } from '../llm/prompts.js';
import { ExtractionError } from './types.js';

export const DEFAULT_MAX_IMAGE_DIMENSION = 4_096;

export interface ImageInfo {
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  width: number;
  height: number;
}

export interface PdfMultimodalInput {
  documentId: string;
  pageCount: number;
  mimeType: 'application/pdf';
  bytes: Uint8Array;
}

export interface MultimodalPageImage {
  page: number;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  dataUrl: string;
}

function readUint16BE(buf: Uint8Array, offset: number): number {
  return ((buf[offset] ?? 0) << 8) | (buf[offset + 1] ?? 0);
}

function readUint32BE(buf: Uint8Array, offset: number): number {
  return (
    (((buf[offset] ?? 0) << 24) |
      ((buf[offset + 1] ?? 0) << 16) |
      ((buf[offset + 2] ?? 0) << 8) |
      (buf[offset + 3] ?? 0)) >>>
    0
  );
}

function parseJpegDimensions(bytes: Uint8Array): { width: number; height: number } | null {
  let offset = 2;
  while (offset + 4 < bytes.byteLength) {
    if (bytes[offset] !== 0xff) {
      break;
    }
    const marker = bytes[offset + 1] ?? 0;
    // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (offset + 9 <= bytes.byteLength) {
        return {
          height: readUint16BE(bytes, offset + 5),
          width: readUint16BE(bytes, offset + 7),
        };
      }
      return null;
    }
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    const segLen = readUint16BE(bytes, offset + 2);
    if (segLen < 2) {
      break;
    }
    offset += 2 + segLen;
  }
  return null;
}

export function inspectImageFromContent(bytes: Uint8Array): ImageInfo {
  if (bytes.byteLength < 12) {
    throw new ExtractionError('Berkas gambar kosong atau rusak.');
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A + IHDR (width @16, height @20)
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes.byteLength >= 24
  ) {
    return {
      mimeType: 'image/png',
      width: readUint32BE(bytes, 16),
      height: readUint32BE(bytes, 20),
    };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    const dims = parseJpegDimensions(bytes);
    if (!dims || dims.width <= 0 || dims.height <= 0) {
      throw new ExtractionError('Dimensi berkas JPEG tidak valid atau rusak.');
    }
    return { mimeType: 'image/jpeg', ...dims };
  }

  // WEBP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: 'image/webp', width: 1, height: 1 };
  }

  throw new ExtractionError(
    'Format gambar tidak valid atau tidak didukung (gunakan PNG/JPG/WEBP).',
  );
}

export function prepareImageDataUrl(
  bytes: Uint8Array,
  maxBytes: number,
  maxDimension: number = DEFAULT_MAX_IMAGE_DIMENSION,
): { mimeType: ImageInfo['mimeType']; dataUrl: string } {
  if (bytes.byteLength > maxBytes) {
    throw new ExtractionError('Ukuran gambar melebihi batas maksimal unggahan.');
  }

  const info = inspectImageFromContent(bytes);
  if (info.width > maxDimension || info.height > maxDimension) {
    throw new ExtractionError(
      `Dimensi gambar (${info.width}x${info.height}) melebihi batas maksimal ${maxDimension}px.`,
    );
  }

  const base64 = Buffer.from(bytes).toString('base64');
  return {
    mimeType: info.mimeType,
    dataUrl: `data:${info.mimeType};base64,${base64}`,
  };
}

export function countPdfPages(bytes: Uint8Array): number {
  if (
    bytes.byteLength < 5 ||
    bytes[0] !== 0x25 ||
    bytes[1] !== 0x50 ||
    bytes[2] !== 0x44 ||
    bytes[3] !== 0x46 ||
    bytes[4] !== 0x2d
  ) {
    throw new ExtractionError('Berkas bukan PDF yang valid.');
  }

  const latin1 = new TextDecoder('latin1').decode(bytes);
  const pageMatches = latin1.match(/\/Type\s*\/Page\b(?!s)/g);
  if (pageMatches && pageMatches.length > 0) {
    return pageMatches.length;
  }

  const countMatch = /\/Type\s*\/Pages[\s\S]*?\/Count\s+(\d+)/.exec(latin1);
  if (countMatch?.[1]) {
    const parsed = Number.parseInt(countMatch[1], 10);
    if (parsed >= 1) {
      return parsed;
    }
  }

  return 1;
}

export function validatePdfForMultimodal(
  documentId: string,
  bytes: Uint8Array,
  maxPages: number,
): PdfMultimodalInput {
  const pageCount = countPdfPages(bytes);
  if (pageCount > maxPages) {
    throw new ExtractionError(
      `Jumlah halaman PDF (${pageCount}) melebihi batas maksimal ${maxPages} halaman.`,
    );
  }
  return {
    documentId,
    pageCount,
    mimeType: 'application/pdf',
    bytes,
  };
}

export async function extractImageMap(
  llm: LlmService,
  bytes: Uint8Array,
  options: { maxBytes: number; maxDimension?: number },
): Promise<StructuredGenerateResult<AiMapOutput>> {
  const prepared = prepareImageDataUrl(
    bytes,
    options.maxBytes,
    options.maxDimension ?? DEFAULT_MAX_IMAGE_DIMENSION,
  );

  return llm.generateStructured({
    task: 'extract',
    messages: buildMultimodalMapPrompt([{ page: 1, dataUrl: prepared.dataUrl }]),
    schema: aiMapOutputSchema,
    schemaName: 'ai_map',
    jsonSchema: getAiMapJsonSchema() as Record<string, unknown>,
    temperature: 0.2,
  });
}
