import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { DEFAULT_CHUNK_TARGET_CHARS } from './chunker.js';
import type { ExtractedChunk } from './types.js';

const MIN_SELECTABLE_TEXT_CHARS = 40;

export interface PdfTextExtractionResult {
  pageCount: number;
  chunks: ExtractedChunk[];
}

export async function tryExtractPdfText(
  bytes: Uint8Array,
  options: {
    maxPages: number;
    chunkTargetChars?: number;
    charsPerPage?: number;
  },
): Promise<PdfTextExtractionResult | null> {
  try {
    const loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(bytes),
      verbosity: 0,
    });
    const pdf = await loadingTask.promise;
    try {
      const pageCount = pdf.numPages;
      if (pageCount <= 0 || pageCount > options.maxPages) {
        return null;
      }

      const targetChars = options.chunkTargetChars ?? DEFAULT_CHUNK_TARGET_CHARS;
      const chunks: ExtractedChunk[] = [];
      let totalChars = 0;
      let currentText = '';
      let currentStartPage = 1;

      for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const content = await page.getTextContent();
        const text = content.items
          .map((item) => ('str' in item && typeof item.str === 'string' ? item.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();

        if (text.length === 0) {
          continue;
        }

        totalChars += text.length;
        const labeled = `[Halaman ${pageNum}]\n${text}`;
        if (currentText.length === 0) {
          currentStartPage = pageNum;
          currentText = labeled;
        } else if (currentText.length + labeled.length + 2 <= targetChars) {
          currentText += `\n\n${labeled}`;
        } else {
          chunks.push({
            index: chunks.length,
            page: currentStartPage,
            text: currentText,
          });
          currentStartPage = pageNum;
          currentText = labeled;
        }
      }

      if (currentText.length > 0) {
        chunks.push({
          index: chunks.length,
          page: currentStartPage,
          text: currentText,
        });
      }

      if (totalChars < MIN_SELECTABLE_TEXT_CHARS || chunks.length === 0) {
        return null;
      }

      return { pageCount, chunks };
    } finally {
      await loadingTask.destroy().catch(() => {});
    }
  } catch {
    return null;
  }
}
