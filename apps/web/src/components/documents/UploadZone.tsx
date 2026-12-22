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
  onUpload: (file: File, onProgress: (percent: number) => void) => Promise<void>;
}

export function UploadZone({
  maxBytes = DEFAULT_MAX_UPLOAD_BYTES,
  disabled = false,
  onUpload,
}: UploadZoneProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingFileName, setUploadingFileName] = useState<string | null>(null);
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
    setUploadProgress(0);
    setUploadingFileName(file.name);
    try {
      await onUpload(file, (pct) => setUploadProgress(Math.min(100, Math.max(0, pct))));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengunggah berkas.');
    } finally {
      setUploading(false);
      setUploadProgress(0);
      setUploadingFileName(null);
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
        <div className="w-full max-w-xs space-y-2">
          <p className="text-sm font-semibold text-foreground">
            {uploading ? 'Mengunggah berkas...' : 'Seret & lepas dokumen di sini'}
          </p>
          {uploading ? (
            <div className="space-y-1.5" role="status" aria-live="polite">
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span className="truncate font-medium text-foreground">{uploadingFileName}</span>
                <span className="shrink-0 tabular-nums font-semibold text-primary">
                  {uploadProgress}%
                </span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-subtle">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-150 ease-out"
                  style={{ width: `${uploadProgress}%` }}
                />
              </div>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              PDF, DOCX, PPTX, TXT, atau gambar (PNG/JPG/WEBP) · Maksimal {formatBytes(maxBytes)}
            </p>
          )}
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
          className="flex items-start gap-2 rounded-md border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : null}
    </div>
  );
}
