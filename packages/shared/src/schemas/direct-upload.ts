import { z } from 'zod';
import { DEFAULT_MAX_UPLOAD_BYTES } from '../constants/upload.js';

export const requestUploadUrlSchema = z.object({
  file_name: z.string().trim().min(1, 'Nama berkas wajib diisi').max(255),
  file_size: z
    .number()
    .int('Ukuran berkas harus bilangan bulat')
    .min(1, 'Berkas kosong tidak dapat diunggah')
    .max(DEFAULT_MAX_UPLOAD_BYTES, 'Ukuran berkas melebihi batas maksimal'),
});
export type RequestUploadUrlInput = z.infer<typeof requestUploadUrlSchema>;

export const requestUploadUrlResponseSchema = z.object({
  upload_id: z.string().trim().min(1),
  upload_url: z.string().url(),
  storage_path: z.string().trim().min(1),
  expires_at: z.string(),
});
export type RequestUploadUrlResponse = z.infer<typeof requestUploadUrlResponseSchema>;

export const finalizeUploadSchema = z.object({
  upload_id: z.string().trim().min(1, 'upload_id wajib diisi'),
  file_name: z.string().trim().min(1, 'Nama berkas wajib diisi').max(255),
});
export type FinalizeUploadInput = z.infer<typeof finalizeUploadSchema>;
