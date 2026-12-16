import type { ExtractedChunk, ExtractedSection } from './types.js';

export const DEFAULT_CHUNK_TARGET_CHARS = 12_000;
export const DEFAULT_CHARS_PER_PAGE = 2_000;

const INDONESIAN_ABBREVIATIONS = new Set([
  'dst',
  'dll',
  'dsb',
  'yg',
  'dr',
  'prof',
  'ir',
  'hj',
  'h',
  'no',
  'hal',
  'hlm',
  'dkk',
  'a.n',
  'u.p',
  's.d',
  'e.g',
  'i.e',
  'vs',
]);

export function estimatePageCount(
  totalChars: number,
  charsPerPage: number = DEFAULT_CHARS_PER_PAGE,
): number {
  return Math.max(1, Math.ceil(totalChars / Math.max(1, charsPerPage)));
}

/**
 * Memecah paragraf menjadi kalimat tanpa memotong singkatan Bahasa Indonesia
 * (dst., dll., dsb., yg., Dr., Prof., dll.) maupun angka desimal/nomor (2.1, 3.5).
 */
export function splitIndonesianSentences(paragraph: string): string[] {
  const text = paragraph.trim();
  if (text.length === 0) {
    return [];
  }

  const sentences: string[] = [];
  let start = 0;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch !== '.' && ch !== '!' && ch !== '?') {
      continue;
    }

    // Lewati tanda titik beruntun (elipsis ...)
    if (ch === '.' && text[i + 1] === '.') {
      continue;
    }

    // Lewati angka desimal / penomoran seperti 2.1 atau 3.5
    const prevCh = text[i - 1] ?? '';
    const nextCh = text[i + 1] ?? '';
    if (ch === '.' && /\d/.test(prevCh) && /\d/.test(nextCh)) {
      continue;
    }

    // Cek akhir kalimat: diikuti tanda kutip/kurung opsional lalu spasi atau akhir string
    let endIdx = i + 1;
    while (endIdx < text.length && /["')\]”]/.test(text[endIdx] ?? '')) {
      endIdx++;
    }

    if (endIdx < text.length && !/\s/.test(text[endIdx] ?? '')) {
      continue;
    }

    // Cek singkatan sebelum titik
    if (ch === '.') {
      const prefix = text.slice(start, i);
      const tokenMatch = /([A-Za-z.]+)$/.exec(prefix);
      const token = tokenMatch?.[1]?.toLowerCase() ?? '';
      if (INDONESIAN_ABBREVIATIONS.has(token)) {
        continue;
      }
    }

    const segment = text.slice(start, endIdx).trim();
    if (segment.length > 0) {
      sentences.push(segment);
    }
    start = endIdx;
    while (start < text.length && /\s/.test(text[start] ?? '')) {
      start++;
    }
    i = start - 1;
  }

  const tail = text.slice(start).trim();
  if (tail.length > 0) {
    sentences.push(tail);
  }

  return sentences;
}

/**
 * Fallback bila sebuah kalimat/paragraf tanpa titik melebihi batas keras `maxChars`.
 */
function splitLongSegmentByWords(segment: string, maxChars: number): string[] {
  const trimmed = segment.trim();
  if (trimmed.length <= maxChars) {
    return trimmed.length > 0 ? [trimmed] : [];
  }

  const parts: string[] = [];
  let cursor = 0;
  while (cursor < trimmed.length) {
    const remaining = trimmed.length - cursor;
    if (remaining <= maxChars) {
      parts.push(trimmed.slice(cursor).trim());
      break;
    }

    const sliceEnd = cursor + maxChars;
    const lastSpace = trimmed.lastIndexOf(' ', sliceEnd);
    const splitAt = lastSpace > cursor ? lastSpace : sliceEnd;
    parts.push(trimmed.slice(cursor, splitAt).trim());
    cursor = splitAt;
    while (cursor < trimmed.length && trimmed[cursor] === ' ') {
      cursor++;
    }
  }
  return parts.filter((p) => p.length > 0);
}

export interface ChunkOptions {
  targetChars?: number;
  charsPerPage?: number;
}

export function chunkSections(
  sections: readonly ExtractedSection[],
  options: ChunkOptions = {},
): { chunks: ExtractedChunk[]; pageCount: number } {
  const targetChars = options.targetChars ?? DEFAULT_CHUNK_TARGET_CHARS;
  const charsPerPage = options.charsPerPage ?? DEFAULT_CHARS_PER_PAGE;

  // Bangun unit-unit atomik berurutan (heading + paragraf/kalimat) tanpa melebihi targetChars
  const units: string[] = [];
  for (const section of sections) {
    if (section.heading && section.heading.trim().length > 0) {
      units.push(section.heading.trim());
    }
    for (const para of section.paragraphs) {
      const p = para.trim();
      if (!p) {
        continue;
      }
      if (p.length <= targetChars) {
        units.push(p);
      } else {
        const sentences = splitIndonesianSentences(p);
        for (const s of sentences) {
          if (s.length <= targetChars) {
            units.push(s);
          } else {
            units.push(...splitLongSegmentByWords(s, targetChars));
          }
        }
      }
    }
  }

  const chunks: ExtractedChunk[] = [];
  let currentParts: string[] = [];
  let currentLen = 0;
  let totalChars = 0;
  let chunkStartOffset = 0;

  const flushChunk = () => {
    if (currentParts.length === 0) {
      return;
    }
    const text = currentParts.join('\n\n');
    const page = estimatePageCount(chunkStartOffset + 1, charsPerPage);
    chunks.push({
      index: chunks.length,
      page,
      text,
    });
    chunkStartOffset = totalChars;
    currentParts = [];
    currentLen = 0;
  };

  for (const unit of units) {
    const separatorLen = currentParts.length > 0 ? 2 : 0;
    if (currentParts.length > 0 && currentLen + separatorLen + unit.length > targetChars) {
      flushChunk();
    }
    currentParts.push(unit);
    currentLen += (currentParts.length > 1 ? 2 : 0) + unit.length;
    totalChars += unit.length;
  }
  flushChunk();

  return {
    chunks,
    pageCount: estimatePageCount(totalChars, charsPerPage),
  };
}
