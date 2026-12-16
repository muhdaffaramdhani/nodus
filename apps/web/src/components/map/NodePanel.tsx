import { ChevronRight, FileText, Link2, Sparkles, X } from 'lucide-react';
import { Fragment } from 'react';
import { Button } from '@/components/ui/button';
import type { RawMapNode } from './layout';
import {
  formatSourceCitation,
  type RelatedConceptItem,
  type SourceDocumentInfo,
} from './node-details';

export interface NodePanelProps {
  node: RawMapNode;
  ancestors: readonly RawMapNode[];
  childrenNodes: readonly RawMapNode[];
  relatedNodes: readonly RelatedConceptItem[];
  sourceDocument?: SourceDocumentInfo;
  onSelectNode: (nodeId: string) => void;
  onClose: () => void;
  onPracticeNode?: (nodeId: string) => void;
  onDeleteLink?: (linkId: string) => void;
}

export function NodePanel({
  node,
  ancestors,
  childrenNodes,
  relatedNodes,
  sourceDocument,
  onSelectNode,
  onClose,
  onPracticeNode,
  onDeleteLink,
}: NodePanelProps) {
  const detailText =
    node.detail && node.detail.trim().length > 0 ? node.detail : 'Tidak ada rincian tambahan.';
  const sourceLabel =
    node.source_doc_id == null && node.source_page == null
      ? 'Dibuat manual'
      : formatSourceCitation(sourceDocument, node.source_page);

  return (
    <aside
      className="bg-surface border-border flex h-full w-full shrink-0 flex-col gap-4 overflow-y-auto border-l p-5 md:w-[360px]"
      aria-label={`Detail simpul ${node.label}`}
    >
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between gap-2">
          <nav
            aria-label="Jalur induk simpul"
            className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-1 text-xs font-medium"
          >
            {ancestors.length > 0 ? (
              ancestors.map((ancestor, index) => (
                <Fragment key={ancestor.id}>
                  {index > 0 ? (
                    <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onSelectNode(ancestor.id)}
                    className="hover:text-foreground truncate rounded-sm text-left transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    {ancestor.label}
                  </button>
                </Fragment>
              ))
            ) : (
              <span>Konsep Utama</span>
            )}
          </nav>

          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel simpul"
            className="text-muted-foreground hover:bg-subtle hover:text-foreground flex size-8 shrink-0 items-center justify-center rounded-md transition-colors focus-visible:outline-2 focus-visible:outline-primary"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </div>

        <h3 className="font-display text-foreground text-xl leading-7 font-semibold break-words">
          {node.label}
        </h3>
      </div>

      <div className="bg-border h-px w-full shrink-0" aria-hidden="true" />

      <section className="flex flex-col gap-2">
        <h4 className="text-muted-foreground text-[11px] font-semibold tracking-[0.44px] uppercase">
          DETAIL
        </h4>
        <div className="bg-subtle rounded-md p-3">
          <p className="text-foreground text-sm leading-[22px] break-words">{detailText}</p>
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="text-muted-foreground text-[11px] font-semibold tracking-[0.44px] uppercase">
          SUB-KONSEP ({childrenNodes.length})
        </h4>
        {childrenNodes.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {childrenNodes.map((child) => (
              <button
                key={child.id}
                type="button"
                onClick={() => onSelectNode(child.id)}
                className="border-border bg-subtle text-foreground hover:border-border-strong hover:bg-border/40 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary"
              >
                {child.label}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">Tidak ada sub-konsep.</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="text-muted-foreground text-[11px] font-semibold tracking-[0.44px] uppercase">
          KONSEP TERKAIT
        </h4>
        {relatedNodes.length > 0 ? (
          <div className="flex flex-wrap gap-2">
            {relatedNodes.map(({ linkId, node: related, linkLabel }) => (
              <div
                key={linkId}
                className="flex items-center gap-1 rounded-full border border-[var(--color-status-primary-border)] bg-[var(--color-status-primary-bg)] text-xs font-medium text-[var(--color-status-primary-fg)]"
              >
                <button
                  type="button"
                  onClick={() => onSelectNode(related.id)}
                  title={linkLabel ? `${related.label} (${linkLabel})` : related.label}
                  className="flex items-center gap-1 rounded-full px-2.5 py-1 transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-primary"
                >
                  <Link2 className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{related.label}</span>
                  {linkLabel ? <span className="opacity-75">· {linkLabel}</span> : null}
                </button>
                {onDeleteLink ? (
                  <button
                    type="button"
                    aria-label={`Hapus hubungan ke ${related.label}`}
                    onClick={() => onDeleteLink(linkId)}
                    className="hover:bg-border/40 mr-1 rounded-full p-0.5 transition-colors focus-visible:outline-2 focus-visible:outline-primary"
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
            ))}
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">Tidak ada konsep terkait.</p>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="text-muted-foreground text-[11px] font-semibold tracking-[0.44px] uppercase">
          SUMBER DOKUMEN
        </h4>
        <div className="border-border bg-subtle flex items-center gap-2 rounded-md border px-3 py-2">
          <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden="true" />
          <p className="text-foreground text-xs font-medium break-words">{sourceLabel}</p>
        </div>
      </section>

      {onPracticeNode ? (
        <>
          <div className="bg-border h-px w-full shrink-0" aria-hidden="true" />
          <Button type="button" className="w-full shrink-0" onClick={() => onPracticeNode(node.id)}>
            <Sparkles className="size-4" aria-hidden="true" />
            <span>Latih simpul ini</span>
          </Button>
        </>
      ) : null}
    </aside>
  );
}
