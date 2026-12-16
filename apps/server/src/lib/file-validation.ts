import { getFileExtension, type DocumentFileType } from '@nodus/shared';

function startsWithBytes(data: Uint8Array, signature: readonly number[], offset = 0): boolean {
  if (data.byteLength < offset + signature.length) {
    return false;
  }
  return signature.every((byte, idx) => data[offset + idx] === byte);
}

function containsAscii(data: Uint8Array, needle: string): boolean {
  const text = new TextDecoder('latin1').decode(data);
  return text.includes(needle);
}

function isValidUtf8Text(data: Uint8Array): boolean {
  for (let i = 0; i < data.byteLength; i++) {
    if (data[i] === 0x00) {
      return false;
    }
  }
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(data);
    return true;
  } catch {
    return false;
  }
}

/**
 * Mendeteksi tipe dokumen dari magic bytes isi file (bukan hanya ekstensi/Content-Type).
 * Mengembalikan `null` jika isi file kosong, tidak cocok dengan ekstensi, atau tidak didukung.
 */
export function detectDocumentTypeFromContent(
  bytes: Uint8Array,
  fileName: string,
): DocumentFileType | null {
  if (bytes.byteLength === 0) {
    return null;
  }

  const ext = getFileExtension(fileName);

  // PDF: %PDF-
  if (ext === '.pdf') {
    return startsWithBytes(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d]) ? 'pdf' : null;
  }

  // Gambar: PNG, JPEG, WEBP
  if (ext === '.png') {
    return startsWithBytes(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      ? 'image'
      : null;
  }
  if (ext === '.jpg' || ext === '.jpeg') {
    return startsWithBytes(bytes, [0xff, 0xd8, 0xff]) ? 'image' : null;
  }
  if (ext === '.webp') {
    return startsWithBytes(bytes, [0x52, 0x49, 0x46, 0x46]) &&
      startsWithBytes(bytes, [0x57, 0x45, 0x42, 0x50], 8)
      ? 'image'
      : null;
  }

  // Office Open XML (ZIP container: PK\x03\x04)
  if (ext === '.docx') {
    const isZip = startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]);
    return isZip && (containsAscii(bytes, 'word/') || containsAscii(bytes, '[Content_Types].xml'))
      ? 'docx'
      : null;
  }
  if (ext === '.pptx') {
    const isZip = startsWithBytes(bytes, [0x50, 0x4b, 0x03, 0x04]);
    return isZip && (containsAscii(bytes, 'ppt/') || containsAscii(bytes, '[Content_Types].xml'))
      ? 'pptx'
      : null;
  }

  // Teks polos UTF-8
  if (ext === '.txt') {
    return isValidUtf8Text(bytes) ? 'txt' : null;
  }

  return null;
}
