import {
  ALLOWED_UPLOAD_ACCEPT,
  DEFAULT_MAX_UPLOAD_BYTES,
  formatBytes,
  validateClientUploadFile,
} from '@nodus/shared';
import { AlertCircle, Upload } from 'lucide-react';
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface UploadZoneProps {
  maxBytes?: number;
  disabled?: boolean;
  onUpload: (file: File) => Promise<void>;
}

export function UploadZone({
  maxBytes = DEFAULT_MAX_UPLOAD_BYTES,
  disabled = false,
  onUpload,
}: UploadZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleFile = async (file: File | undefined) => {
    if (!file) {
      return;
    }

    const check = validateClientUploadFile(file, maxBytes);
    if (!check.ok) {
      setError(check.error);
      return;
    }

    setError(null);
    setUploading(true);
    try {
      await onUpload(file);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah berkas.');
    } finally {
      setUploading(false);
      if (inputRef.current) {
        inputRef.current.value = '';
      }
    }
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    void handleFile(e.target.files?.[0]);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    if (disabled || uploading) {
      return;
    }
    void handleFile(e.dataTransfer.files[0]);
  };

  return (
    <div className="space-y-3">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled && !uploading) {
            setDragging(true);
          }
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        className={cn(
          'flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-6 text-center transition-colors',
          dragging
            ? 'border-primary bg-primary-soft-bg'
            : 'border-border-strong bg-surface hover:border-[var(--color-primary-500)]',
          (disabled || uploading) && 'opacity-60',
        )}
      >
        <div className="flex size-12 items-center justify-center rounded-full bg-primary-soft-bg text-primary-soft-fg">
          <Upload className="size-5" aria-hidden="true" />
        </div>
        <div className="space-y-1">
          <p className="text-sm font-semibold text-foreground">
            {uploading ? 'Mengunggah berkas...' : 'Seret & lepas dokumen di sini'}
          </p>
          <p className="text-xs text-muted-foreground">
            PDF, DOCX, PPTX, TXT, atau gambar (PNG/JPG/WEBP) · Maksimal {formatBytes(maxBytes)}
          </p>
        </div>

        <input
          ref={inputRef}
          type="file"
          accept={ALLOWED_UPLOAD_ACCEPT}
          onChange={handleInputChange}
          className="hidden"
          disabled={disabled || uploading}
          aria-label="Pilih berkas dokumen"
        />

        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || uploading}
          onClick={() => inputRef.current?.click()}
        >
          Pilih Berkas
        </Button>
      </div>

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}
