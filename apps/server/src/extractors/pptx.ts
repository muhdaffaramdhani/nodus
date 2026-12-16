import { inflateRawSync } from 'node:zlib';
import { OfficeParser, type OfficeContentNode, type SlideMetadata } from 'officeparser';
import { DEFAULT_CHUNK_TARGET_CHARS } from './chunker.js';
import { DEFAULT_MAX_DOCX_UNCOMPRESSED_BYTES, assertSafeZipUncompressedSize } from './docx.js';
import { ExtractionError, type ExtractedChunk, type ExtractionResult } from './types.js';

export const DEFAULT_SLIDES_PER_CHUNK = 8;

export interface ExtractPptxOptions {
  maxPages?: number;
  chunkTargetChars?: number;
  slidesPerChunk?: number;
  maxUncompressedBytes?: number;
}

function collectTextExcludingNotes(node: OfficeContentNode): string {
  if (node.type === 'note') {
    return '';
  }
  if (Array.isArray(node.children) && node.children.length > 0) {
    return node.children
      .map((child) => collectTextExcludingNotes(child))
      .filter((t) => t.length > 0)
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return node.text?.trim() ?? '';
}

function collectNoteText(node: OfficeContentNode): string {
  if (node.type === 'note') {
    return collectFullNodeText(node);
  }
  if (Array.isArray(node.children) && node.children.length > 0) {
    return node.children
      .map((child) => collectNoteText(child))
      .filter((t) => t.length > 0)
      .join('\n')
      .trim();
  }
  return '';
}

function collectFullNodeText(node: OfficeContentNode): string {
  if (Array.isArray(node.children) && node.children.length > 0) {
    return node.children
      .map((child) => collectFullNodeText(child))
      .filter((t) => t.length > 0)
      .join('\n')
      .trim();
  }
  return node.text?.trim() ?? '';
}

function readZipEntries(bytes: Uint8Array): Map<string, string> {
  const entries = new Map<string, string>();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let i = 0;
  while (i <= bytes.byteLength - 30) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x03 &&
      bytes[i + 3] === 0x04
    ) {
      const method = view.getUint16(i + 8, true);
      const compSize = view.getUint32(i + 18, true);
      const nameLen = view.getUint16(i + 26, true);
      const extraLen = view.getUint16(i + 28, true);
      const nameStart = i + 30;
      const dataStart = nameStart + nameLen + extraLen;
      const name = new TextDecoder('utf-8').decode(bytes.subarray(nameStart, nameStart + nameLen));

      if (
        (name.startsWith('ppt/slides/_rels/') || name.startsWith('ppt/notesSlides/')) &&
        dataStart + compSize <= bytes.byteLength
      ) {
        const raw = bytes.subarray(dataStart, dataStart + compSize);
        try {
          const decoded =
            method === 0 ? raw : method === 8 ? inflateRawSync(raw) : new Uint8Array(0);
          if (decoded.byteLength > 0) {
            entries.set(name, new TextDecoder('utf-8').decode(decoded));
          }
        } catch {
          // Abaikan entry yang tidak bisa didekompresi
        }
      }
      i = dataStart + compSize;
    } else {
      i++;
    }
  }
  return entries;
}

function extractXmlTextRuns(xml: string): string {
  const matches = xml.matchAll(/<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>/g);
  const runs: string[] = [];
  for (const m of matches) {
    const val = (m[1] ?? '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .trim();
    if (val) {
      runs.push(val);
    }
  }
  return runs.join(' ').replace(/\s+/g, ' ').trim();
}

function extractSpeakerNotesFromZip(bytes: Uint8Array): Map<number, string> {
  const notesBySlide = new Map<number, string>();
  const zipEntries = readZipEntries(bytes);

  for (const [entryName, relsXml] of zipEntries.entries()) {
    const slideMatch = /^ppt\/slides\/_rels\/slide(\d+)\.xml\.rels$/i.exec(entryName);
    if (!slideMatch?.[1]) {
      continue;
    }
    const slideNumber = Number.parseInt(slideMatch[1], 10);
    const targetMatch = /Type="[^"]*\/notesSlide"[^>]*Target="([^"]+)"/i.exec(relsXml);
    if (!targetMatch?.[1]) {
      continue;
    }
    const resolvedPath = targetMatch[1].replace(/^\.\.\//, 'ppt/').replace(/^\/+/, '');
    const notesXml = zipEntries.get(resolvedPath);
    if (!notesXml) {
      continue;
    }
    const text = extractXmlTextRuns(notesXml);
    if (text) {
      notesBySlide.set(slideNumber, text);
    }
  }

  return notesBySlide;
}

export async function extractPptxDocument(
  bytes: Uint8Array,
  options: ExtractPptxOptions = {},
): Promise<ExtractionResult> {
  if (bytes.byteLength === 0) {
    throw new ExtractionError('Berkas PPTX kosong.');
  }

  const maxUncompressed = options.maxUncompressedBytes ?? DEFAULT_MAX_DOCX_UNCOMPRESSED_BYTES;
  assertSafeZipUncompressedSize(bytes, maxUncompressed);

  const slideNodes: OfficeContentNode[] = [];
  const notesById = new Map<string, string>();

  try {
    const ast = await OfficeParser.parseOffice(Buffer.from(bytes), {
      ignoreNotes: false,
      ignoreSlideMasters: true,
      extractAttachments: false,
      ocr: false,
    });

    for (const node of ast.content) {
      if (node.type === 'slide') {
        slideNodes.push(node);
      } else if (node.type === 'note') {
        const meta = node.metadata as { noteId?: string } | undefined;
        const text = collectFullNodeText(node);
        if (meta?.noteId && text) {
          notesById.set(meta.noteId, text);
        }
      }
    }
  } catch (error) {
    if (error instanceof ExtractionError) {
      throw error;
    }
    throw new ExtractionError(
      'Berkas PPTX gagal dibaca. Pastikan berkas berformat .pptx yang valid dan tidak rusak.',
    );
  }

  const actualSlideCount = slideNodes.length;
  if (actualSlideCount === 0) {
    throw new ExtractionError('Dokumen PPTX tidak memiliki slide.');
  }

  const maxPages = options.maxPages ?? 100;
  if (actualSlideCount > maxPages) {
    throw new ExtractionError(
      `Jumlah slide (${actualSlideCount}) melebihi batas maksimal ${maxPages} halaman/slide.`,
    );
  }

  const zipNotesBySlide = extractSpeakerNotesFromZip(bytes);
  const nonEmptySlides: Array<{ slideNumber: number; text: string }> = [];

  slideNodes.forEach((slideNode, idx) => {
    const meta = slideNode.metadata as SlideMetadata | undefined;
    const slideNumber =
      typeof meta?.slideNumber === 'number' && meta.slideNumber >= 1 ? meta.slideNumber : idx + 1;

    const bodyText = collectTextExcludingNotes(slideNode);
    const inlineNotes = collectNoteText(slideNode);
    const linkedNotes = meta?.noteId ? (notesById.get(meta.noteId) ?? '') : '';
    const astNotes = [inlineNotes, linkedNotes]
      .filter((s) => s.length > 0)
      .join('\n')
      .trim();
    const notesText = astNotes || (zipNotesBySlide.get(slideNumber) ?? '');

    if (!bodyText && !notesText) {
      return;
    }

    const segments: string[] = [`[Slide ${slideNumber}]`];
    if (bodyText) {
      segments.push(bodyText);
    }
    if (notesText) {
      segments.push(`[Catatan Pembicara]: ${notesText}`);
    }

    nonEmptySlides.push({
      slideNumber,
      text: segments.join('\n'),
    });
  });

  if (nonEmptySlides.length === 0) {
    throw new ExtractionError(
      'Dokumen PPTX tidak mengandung teks yang dapat dibaca (semua slide kosong atau hanya berisi gambar).',
    );
  }

  const targetChars = options.chunkTargetChars ?? DEFAULT_CHUNK_TARGET_CHARS;
  const slidesPerChunk = options.slidesPerChunk ?? DEFAULT_SLIDES_PER_CHUNK;

  const chunks: ExtractedChunk[] = [];
  let batch: Array<{ slideNumber: number; text: string }> = [];
  let batchLen = 0;

  const flushBatch = () => {
    if (batch.length === 0) {
      return;
    }
    chunks.push({
      index: chunks.length,
      page: batch[0]!.slideNumber,
      text: batch.map((s) => s.text).join('\n\n'),
    });
    batch = [];
    batchLen = 0;
  };

  for (const slide of nonEmptySlides) {
    const sep = batch.length > 0 ? 2 : 0;
    if (
      batch.length > 0 &&
      (batch.length >= slidesPerChunk || batchLen + sep + slide.text.length > targetChars)
    ) {
      flushBatch();
    }
    batch.push(slide);
    batchLen += (batch.length > 1 ? 2 : 0) + slide.text.length;
  }
  flushBatch();

  return {
    chunks,
    pageCount: actualSlideCount,
    isEstimatedPages: false,
  };
}
