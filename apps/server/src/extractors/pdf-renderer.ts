import { createCanvas } from '@napi-rs/canvas';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { DEFAULT_MAX_IMAGE_DIMENSION, type MultimodalPageImage } from './multimodal.js';
import { ExtractionError } from './types.js';

export interface PdfRenderOptions {
  maxPages: number;
  startPage?: number;
  endPage?: number;
  scale?: number;
  maxPixelsPerPage?: number;
  maxDimension?: number;
}

export interface PdfRenderResult {
  pageCount: number;
  pages: MultimodalPageImage[];
}

export interface PdfPageRenderer {
  renderPages(bytes: Uint8Array, options: PdfRenderOptions): Promise<PdfRenderResult>;
}

export function computeSafeRenderScale(
  baseWidth: number,
  baseHeight: number,
  desiredScale: number,
  maxPixels: number,
  maxDimension: number,
): number {
  let scale = desiredScale;
  const maxDim = Math.max(baseWidth, baseHeight);
  if (maxDim * scale > maxDimension) {
    scale = maxDimension / maxDim;
  }
  const pixels = baseWidth * scale * (baseHeight * scale);
  if (pixels > maxPixels) {
    scale = Math.sqrt(maxPixels / (baseWidth * baseHeight));
  }
  return Math.max(0.25, scale);
}

export class PdfjsPageRenderer implements PdfPageRenderer {
  async renderPages(bytes: Uint8Array, options: PdfRenderOptions): Promise<PdfRenderResult> {
    const desiredScale = options.scale ?? 1.5;
    const maxPixels = options.maxPixelsPerPage ?? 2_400_000;
    const maxDimension = options.maxDimension ?? DEFAULT_MAX_IMAGE_DIMENSION;

    const loadingTask = pdfjsLib.getDocument({
      data: bytes,
      useSystemFonts: false,
      disableFontFace: false,
      verbosity: 0,
    });

    const pdf = await loadingTask.promise;
    try {
      const pageCount = pdf.numPages;
      if (pageCount <= 0) {
        throw new ExtractionError('Berkas PDF tidak memiliki halaman.');
      }
      if (pageCount > options.maxPages) {
        throw new ExtractionError(
          `Jumlah halaman PDF (${pageCount}) melebihi batas maksimal ${options.maxPages} halaman.`,
        );
      }

      const pages: MultimodalPageImage[] = [];
      const firstPage = Math.max(1, options.startPage ?? 1);
      const lastPage = Math.min(pageCount, options.endPage ?? pageCount);
      for (let pageNum = firstPage; pageNum <= lastPage; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const baseViewport = page.getViewport({ scale: 1 });
        const safeScale = computeSafeRenderScale(
          baseViewport.width,
          baseViewport.height,
          desiredScale,
          maxPixels,
          maxDimension,
        );
        const viewport = page.getViewport({ scale: safeScale });
        const width = Math.max(1, Math.floor(viewport.width));
        const height = Math.max(1, Math.floor(viewport.height));

        const canvas = createCanvas(width, height);
        const context = canvas.getContext('2d');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
        await page.render({
          canvas: canvas as unknown as HTMLCanvasElement,
          canvasContext: context as unknown as CanvasRenderingContext2D,
          viewport,
        }).promise;

        const pngBuffer = canvas.toBuffer('image/png');
        const base64 = pngBuffer.toString('base64');
        pages.push({
          page: pageNum,
          mimeType: 'image/png',
          dataUrl: `data:image/png;base64,${base64}`,
        });
        page.cleanup();
      }

      return { pageCount, pages };
    } finally {
      await pdf.cleanup();
      await loadingTask.destroy();
    }
  }
}
