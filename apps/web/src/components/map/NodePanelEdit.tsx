import {
  MAX_DETAIL_CHARS,
  MAX_LABEL_CHARS,
  manualNodeDetailSchema,
  nodeLabelSchema,
  type UpdateNodeRequest,
} from '@nodus/shared';
import { Info, Loader2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import type { RawMapNode } from './layout';

export interface NodePanelEditProps {
  node: RawMapNode;
  parentLabel?: string | null;
  focusLabelTrigger?: number;
  onSave: (nodeId: string, payload: UpdateNodeRequest) => Promise<void>;
  onCancel: () => void;
  onClose: () => void;
}

export function NodePanelEdit({
  node,
  parentLabel,
  focusLabelTrigger = 0,
  onSave,
  onCancel,
  onClose,
}: NodePanelEditProps) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const [label, setLabel] = useState(node.label);
  const [detail, setDetail] = useState(node.detail ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setLabel(node.label);
    setDetail(node.detail ?? '');
    setError(null);
  }, [node.id, node.label, node.detail]);

  useEffect(() => {
    if (focusLabelTrigger > 0) {
      const input = formRef.current?.querySelector<HTMLInputElement>('#edit-node-label');
      input?.focus();
      input?.select();
    }
  }, [focusLabelTrigger]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) {
      return;
    }

    const parsedLabel = nodeLabelSchema.safeParse(label);
    if (!parsedLabel.success) {
      setError(parsedLabel.error.issues[0]?.message ?? 'Label tidak valid.');
      return;
    }

    const parsedDetail = manualNodeDetailSchema.safeParse(detail);
    if (!parsedDetail.success) {
      setError(parsedDetail.error.issues[0]?.message ?? 'Detail tidak valid.');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave(node.id, {
        label: parsedLabel.data,
        detail: parsedDetail.data,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menyimpan perubahan simpul.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <aside
      className="bg-surface border-border flex h-full w-full shrink-0 flex-col gap-4 overflow-y-auto border-l p-5 md:w-[360px]"
      aria-label={`Edit simpul ${node.label}`}
    >
      <div className="border-border flex items-start justify-between gap-2 border-b pb-4">
        <div className="min-w-0">
          <p className="text-muted-foreground truncate text-xs font-medium">
            {parentLabel ? `Induk: ${parentLabel}` : 'Akar peta'}
          </p>
          <h2 className="font-display text-foreground truncate text-lg font-semibold">
            Edit simpul
          </h2>
        </div>
        <Button variant="ghost" size="icon" aria-label="Tutup panel" onClick={onClose}>
          <X className="size-4" />
        </Button>
      </div>

      <form
        ref={formRef}
        onSubmit={(e) => void handleSubmit(e)}
        className="flex flex-1 flex-col gap-4"
      >
        {error ? (
          <div
            role="alert"
            className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}

        <div className="space-y-1.5">
          <label htmlFor="edit-node-label" className="text-foreground block text-xs font-semibold">
            Label simpul
          </label>
          <Input
            id="edit-node-label"
            value={label}
            maxLength={MAX_LABEL_CHARS}
            disabled={saving}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Maksimal 6 kata"
          />
          <p className="text-muted-foreground text-[11px]">
            1–6 kata, maksimal {MAX_LABEL_CHARS} karakter.
          </p>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="edit-node-detail" className="text-foreground block text-xs font-semibold">
            Detail
          </label>
          <textarea
            id="edit-node-detail"
            value={detail}
            maxLength={MAX_DETAIL_CHARS}
            disabled={saving}
            onChange={(e) => setDetail(e.target.value)}
            rows={6}
            placeholder="Penjelasan singkat konsep..."
            className="border-border bg-surface text-foreground placeholder:text-muted-foreground focus-visible:outline-primary w-full rounded-md border px-3 py-2 text-sm focus-visible:outline-2"
          />
          <p className="text-muted-foreground text-[11px]">
            {detail.trim().length}/{MAX_DETAIL_CHARS} karakter
          </p>
        </div>

        <div className="border-border bg-subtle text-muted-foreground flex items-start gap-2 rounded-md border p-3 text-xs">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p>
            Simpul yang Anda edit akan ditandai sebagai buatan/edit pengguna dan tidak akan ditimpa
            saat penggabungan dokumen baru.
          </p>
        </div>

        <div className="mt-auto flex flex-col gap-2 pt-2">
          <Button type="submit" disabled={saving}>
            {saving ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                <span>Menyimpan…</span>
              </>
            ) : (
              <span>Simpan perubahan</span>
            )}
          </Button>
          <Button type="button" variant="secondary" disabled={saving} onClick={onCancel}>
            Batal
          </Button>
        </div>
      </form>
    </aside>
  );
}
