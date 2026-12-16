export const DEFAULT_MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB
export const DEFAULT_MAX_UPLOAD_PAGES = 100;

export const ALLOWED_UPLOAD_EXTENSIONS = [
  '.pdf',
  '.docx',
  '.pptx',
  '.txt',
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
] as const;

export const ALLOWED_UPLOAD_ACCEPT = ALLOWED_UPLOAD_EXTENSIONS.join(',');

export function getFileExtension(fileName: string): string {
  const base = fileName.split(/[/\\]/).pop() ?? '';
  const dotIdx = base.lastIndexOf('.');
  if (dotIdx <= 0) {
    return '';
  }
  return base.slice(dotIdx).toLowerCase();
}

export function sanitizeFileName(rawName: string): string {
  const base = rawName.split(/[/\\]/).pop() ?? '';
  const cleaned = base
    .replace(/[^a-zA-Z0-9._\-\s()]/g, '_')
    .trim()
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : 'dokumen';
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateClientUploadFile(
  file: { name: string; size: number },
  maxBytes: number = DEFAULT_MAX_UPLOAD_BYTES,
): { ok: true } | { ok: false; error: string } {
  if (file.size <= 0) {
    return { ok: false, error: 'File kosong tidak dapat diunggah.' };
  }
  if (file.size > maxBytes) {
    return {
      ok: false,
      error: `Ukuran file melebihi batas maksimal ${formatBytes(maxBytes)}.`,
    };
  }
  const ext = getFileExtension(file.name);
  if (!(ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(ext)) {
    return {
      ok: false,
      error: 'Tipe file tidak didukung. Gunakan PDF, DOCX, PPTX, TXT, atau gambar (PNG/JPG/WEBP).',
    };
  }
  return { ok: true };
}
