import mammoth from 'mammoth';
import { ExtractionError, type ExtractedSection } from './types.js';

export const DEFAULT_MAX_DOCX_UNCOMPRESSED_BYTES = 50 * 1024 * 1024; // 50 MB

function readUint32LE(buf: Uint8Array, offset: number): number {
  return (
    ((buf[offset] ?? 0) |
      ((buf[offset + 1] ?? 0) << 8) |
      ((buf[offset + 2] ?? 0) << 16) |
      ((buf[offset + 3] ?? 0) << 24)) >>>
    0
  );
}

function readUint16LE(buf: Uint8Array, offset: number): number {
  return (buf[offset] ?? 0) | ((buf[offset + 1] ?? 0) << 8);
}

/**
 * Memeriksa ukuran tidak terkompresi di header ZIP (Central Directory / Local File Header)
 * untuk mencegah zip bomb sebelum didekompresi oleh mammoth.
 */
export function assertSafeZipUncompressedSize(
  bytes: Uint8Array,
  maxUncompressedBytes: number = DEFAULT_MAX_DOCX_UNCOMPRESSED_BYTES,
): void {
  let totalUncompressed = 0;
  let foundHeader = false;

  // Scan Central Directory File Headers (PK\x01\x02)
  for (let i = 0; i <= bytes.byteLength - 46; i++) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x01 &&
      bytes[i + 3] === 0x02
    ) {
      foundHeader = true;
      const uncompressedSize = readUint32LE(bytes, i + 24);
      const nameLen = readUint16LE(bytes, i + 28);
      const extraLen = readUint16LE(bytes, i + 30);
      const commentLen = readUint16LE(bytes, i + 32);

      totalUncompressed += uncompressedSize;
      if (uncompressedSize > maxUncompressedBytes || totalUncompressed > maxUncompressedBytes) {
        throw new ExtractionError(
          'Ukuran hasil dekompresi DOCX melebihi batas keamanan (potensi zip bomb).',
        );
      }
      i += 45 + nameLen + extraLen + commentLen;
    }
  }

  // Fallback: scan Local File Headers (PK\x03\x04) jika Central Directory tidak terbaca
  if (!foundHeader) {
    for (let i = 0; i <= bytes.byteLength - 30; i++) {
      if (
        bytes[i] === 0x50 &&
        bytes[i + 1] === 0x4b &&
        bytes[i + 2] === 0x03 &&
        bytes[i + 3] === 0x04
      ) {
        const uncompressedSize = readUint32LE(bytes, i + 22);
        totalUncompressed += uncompressedSize;
        if (uncompressedSize > maxUncompressedBytes || totalUncompressed > maxUncompressedBytes) {
          throw new ExtractionError(
            'Ukuran hasil dekompresi DOCX melebihi batas keamanan (potensi zip bomb).',
          );
        }
      }
    }
  }
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

export function htmlToSections(html: string): ExtractedSection[] {
  const sections: ExtractedSection[] = [];
  let current: ExtractedSection = { paragraphs: [] };

  const blockRegex = /<(h[1-6]|p|li|td|th)\b[^>]*>([\s\S]*?)<\/\1>/gi;
  let match: RegExpExecArray | null;

  while ((match = blockRegex.exec(html)) !== null) {
    const tag = (match[1] ?? '').toLowerCase();
    const text = stripTags(match[2] ?? '');
    if (!text) {
      continue;
    }

    if (tag.startsWith('h')) {
      if (current.heading || current.paragraphs.length > 0) {
        sections.push(current);
      }
      current = { heading: text, paragraphs: [] };
    } else {
      current.paragraphs.push(text);
    }
  }

  if (current.heading || current.paragraphs.length > 0) {
    sections.push(current);
  }

  return sections;
}

export async function extractDocxSections(
  bytes: Uint8Array,
  maxUncompressedBytes: number = DEFAULT_MAX_DOCX_UNCOMPRESSED_BYTES,
): Promise<ExtractedSection[]> {
  if (bytes.byteLength === 0) {
    throw new ExtractionError('Berkas DOCX kosong.');
  }

  assertSafeZipUncompressedSize(bytes, maxUncompressedBytes);

  let html = '';
  try {
    // mammoth hanya membaca konten dokumen Word dan mengabaikan macro VBA.
    const result = await mammoth.convertToHtml({ buffer: Buffer.from(bytes) });
    html = result.value;
  } catch {
    throw new ExtractionError(
      'Berkas DOCX gagal dibaca. Pastikan berkas tidak rusak atau terenkripsi.',
    );
  }

  const sections = htmlToSections(html);
  const hasText = sections.some(
    (s) => Boolean(s.heading?.trim()) || s.paragraphs.some((p) => p.trim().length > 0),
  );

  if (!hasText) {
    throw new ExtractionError(
      'Dokumen DOCX tidak mengandung teks yang dapat dibaca (mungkin hanya berisi gambar).',
    );
  }

  return sections;
}
