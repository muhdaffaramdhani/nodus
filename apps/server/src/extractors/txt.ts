import { ExtractionError, type ExtractedSection } from './types.js';

/**
 * Mengekstrak teks dari berkas TXT UTF-8 (menangani BOM UTF-8).
 * Menolak byte non-UTF-8 atau teks kosong dengan pesan yang jelas.
 */
export function extractTxtSections(bytes: Uint8Array): ExtractedSection[] {
  if (bytes.byteLength === 0) {
    throw new ExtractionError('Berkas TXT kosong dan tidak memiliki isi untuk diproses.');
  }

  // Deteksi & lewati UTF-8 BOM (EF BB BF)
  let slice = bytes;
  if (bytes.byteLength >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    slice = bytes.subarray(3);
  }

  for (let i = 0; i < slice.byteLength; i++) {
    if (slice[i] === 0x00) {
      throw new ExtractionError('Berkas TXT bukan teks UTF-8 yang valid (mengandung byte biner).');
    }
  }

  let decoded: string;
  try {
    decoded = new TextDecoder('utf-8', { fatal: true }).decode(slice);
  } catch {
    throw new ExtractionError('Berkas TXT gagal dibaca karena bukan encoding UTF-8 yang valid.');
  }

  const normalized = decoded.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
  if (normalized.length === 0) {
    throw new ExtractionError('Berkas TXT tidak mengandung teks yang dapat dibaca.');
  }

  const paragraphs = normalized
    .split(/\n{2,}/)
    .map((p) => p.replace(/\n+/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((p) => p.length > 0);

  return [{ paragraphs }];
}
