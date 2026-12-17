import { randomUUID } from 'node:crypto';
import {
  MAX_NODES_PER_DOCUMENT,
  aiMergeOutputSchema,
  getAiMergeJsonSchema,
  validateMergeOutput,
  type ExistingNodeRef,
  type MergeDocumentResponse,
  type MergeOperation,
} from '@nodus/shared';
import type { StorageProvider } from '../adapters/types.js';
import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/index.js';
import {
  extractTextDocument,
  prepareImageDataUrl,
  type MultimodalPageImage,
} from '../extractors/index.js';
import { PdfjsPageRenderer, type PdfPageRenderer } from '../extractors/pdf-renderer.js';
import {
  LlmValidationError,
  buildMergePrompt,
  buildMultimodalMergePrompt,
  type LlmService,
} from '../llm/index.js';
import {
  createMergeDraftIdempotent,
  getDocumentById,
  getPendingMergeDraftByDocument,
  listNodesBySession,
  logUsage,
  transitionDocumentStatus,
  type NodeRow,
} from '../repositories/index.js';
import { PDF_PAGES_PER_BATCH } from './process-document.js';

const MAX_EXISTING_MAP_PROMPT_CHARS = 8000;
const DETAIL_SNIPPET_CHARS = 120;

export class MergeDocumentError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 400 | 404 | 422,
  ) {
    super(message);
    this.name = 'MergeDocumentError';
  }
}

export function serializeCompactExistingMap(nodes: readonly NodeRow[]): string {
  const compact = nodes.map((n) => ({
    id: n.id,
    label: n.label,
    parent_id: n.parent_id,
    ...(n.edited_by_user ? { edited_by_user: true } : {}),
    detail:
      n.detail.length > DETAIL_SNIPPET_CHARS
        ? `${n.detail.slice(0, DETAIL_SNIPPET_CHARS)}…`
        : n.detail,
  }));

  let json = JSON.stringify(compact);
  while (json.length > MAX_EXISTING_MAP_PROMPT_CHARS && compact.length > 1) {
    compact.pop();
    json = JSON.stringify(compact);
  }
  return json;
}

function attachDocumentSource(
  op: MergeOperation,
  documentId: string,
  fallbackPage: number,
): MergeOperation {
  if (op.type === 'add_node') {
    return {
      ...op,
      source: { page: op.source.page, doc_id: documentId },
    };
  }
  if (op.type === 'extend_detail') {
    return {
      ...op,
      source: { page: op.source?.page ?? fallbackPage, doc_id: documentId },
    };
  }
  if (op.type === 'merge_into') {
    return {
      ...op,
      source: { page: op.source.page, doc_id: documentId },
    };
  }
  return op;
}

export async function mergeDocumentForDocument(params: {
  userId: string;
  db: AppDatabase;
  storage: StorageProvider;
  llm: LlmService;
  env: AppEnv;
  documentId: string;
  pdfRenderer?: PdfPageRenderer;
}): Promise<MergeDocumentResponse> {
  const { userId, db, storage, llm, env, documentId, pdfRenderer } = params;

  const doc = await getDocumentById(userId, db, documentId);
  if (!doc) {
    throw new MergeDocumentError('Dokumen tidak ditemukan', 404);
  }

  const existingDraft = await getPendingMergeDraftByDocument(userId, db, documentId);
  if (existingDraft) {
    return {
      draft: {
        id: existingDraft.id,
        user_id: existingDraft.user_id,
        session_id: existingDraft.session_id,
        document_id: existingDraft.document_id,
        operations_json: existingDraft.operations_json,
        status: existingDraft.status as 'pending' | 'applied' | 'rejected',
      },
      operations_count: existingDraft.operations_json.length,
      truncated_add_nodes: 0,
      message: 'Draf penggabungan untuk dokumen ini sudah tersedia.',
    };
  }

  const existingNodes = await listNodesBySession(userId, db, doc.session_id);
  if (existingNodes.length === 0) {
    throw new MergeDocumentError(
      'Sesi belum memiliki peta konsep. Proses sebagai dokumen pertama.',
      400,
    );
  }

  const fileBytes = await storage.get(doc.storage_path);
  if (!fileBytes) {
    throw new MergeDocumentError('Berkas dokumen tidak ditemukan di penyimpanan', 404);
  }

  let didTransitionToProcessing = false;
  if (doc.status === 'uploaded' || doc.status === 'failed') {
    await transitionDocumentStatus(userId, db, documentId, 'processing');
    didTransitionToProcessing = true;
  }

  const existingMapJson = serializeCompactExistingMap(existingNodes);
  const knownNodeRefs: ExistingNodeRef[] = existingNodes.map((n) => ({
    id: n.id,
    edited_by_user: n.edited_by_user,
  }));

  const allOperations: MergeOperation[] = [];
  let addNodeCount = 0;
  let truncatedAddNodes = 0;
  let totalTokensIn = 0;
  let totalTokensOut = 0;

  try {
    const schema = getAiMergeJsonSchema() as Record<string, unknown>;

    const handleChunkResult = (operations: readonly MergeOperation[], fallbackPage: number) => {
      const validation = validateMergeOutput({ operations }, knownNodeRefs);
      if (!validation.success) {
        throw new LlmValidationError(validation.errors.join('; '));
      }

      for (const op of validation.data.operations) {
        if (op.type === 'add_node') {
          if (addNodeCount >= MAX_NODES_PER_DOCUMENT) {
            truncatedAddNodes += 1;
            continue;
          }
          addNodeCount += 1;
          knownNodeRefs.push({ id: op.temp_id, edited_by_user: false });
        }
        allOperations.push(attachDocumentSource(op, documentId, fallbackPage));
      }
    };

    if (doc.file_type === 'txt' || doc.file_type === 'docx' || doc.file_type === 'pptx') {
      const extracted = await extractTextDocument(doc.file_type, fileBytes, {
        maxPages: env.MAX_UPLOAD_PAGES,
        chunkTargetChars: env.CHUNK_TARGET_CHARS,
        charsPerPage: env.CHARS_PER_PAGE,
        maxDocxUncompressedBytes: env.MAX_DOCX_UNCOMPRESSED_BYTES,
      });

      for (let i = 0; i < extracted.chunks.length; i += 1) {
        const chunk = extracted.chunks[i]!;
        const remainingBudget = Math.max(0, MAX_NODES_PER_DOCUMENT - addNodeCount);
        const messages = buildMergePrompt(
          {
            existingNodesJson: existingMapJson,
            remainingAddNodeBudget: remainingBudget,
            startPage: chunk.page,
            tempIdPrefix: `m${i + 1}_`,
          },
          chunk.text,
        );

        const res = await llm.generateStructured({
          task: 'merge',
          messages,
          schema: aiMergeOutputSchema,
          schemaName: 'ai_merge',
          jsonSchema: schema,
        });
        totalTokensIn += res.tokens_in;
        totalTokensOut += res.tokens_out;
        handleChunkResult(res.data.operations, chunk.page);
      }
    } else if (doc.file_type === 'image') {
      const prepared = prepareImageDataUrl(
        fileBytes,
        env.MAX_UPLOAD_BYTES,
        env.MAX_IMAGE_DIMENSION,
      );
      const messages = buildMultimodalMergePrompt(
        {
          existingNodesJson: existingMapJson,
          remainingAddNodeBudget: MAX_NODES_PER_DOCUMENT,
          startPage: 1,
          tempIdPrefix: 'm1_',
        },
        [{ page: 1, dataUrl: prepared.dataUrl }],
      );
      const res = await llm.generateStructured({
        task: 'merge',
        messages,
        schema: aiMergeOutputSchema,
        schemaName: 'ai_merge',
        jsonSchema: schema,
      });
      totalTokensIn += res.tokens_in;
      totalTokensOut += res.tokens_out;
      handleChunkResult(res.data.operations, 1);
    } else if (doc.file_type === 'pdf') {
      const renderer = pdfRenderer ?? new PdfjsPageRenderer();
      const rendered = await renderer.renderPages(fileBytes, {
        maxPages: env.MAX_UPLOAD_PAGES,
        scale: env.PDF_RENDER_SCALE,
        maxPixelsPerPage: env.PDF_MAX_RENDER_PIXELS,
        maxDimension: env.MAX_IMAGE_DIMENSION,
      });

      for (let start = 0; start < rendered.pages.length; start += PDF_PAGES_PER_BATCH) {
        const batch: MultimodalPageImage[] = rendered.pages.slice(
          start,
          start + PDF_PAGES_PER_BATCH,
        );
        const batchIndex = Math.floor(start / PDF_PAGES_PER_BATCH) + 1;
        const startPage = batch[0]?.page ?? 1;
        const remainingBudget = Math.max(0, MAX_NODES_PER_DOCUMENT - addNodeCount);

        const messages = buildMultimodalMergePrompt(
          {
            existingNodesJson: existingMapJson,
            remainingAddNodeBudget: remainingBudget,
            startPage,
            tempIdPrefix: `m${batchIndex}_`,
          },
          batch,
        );
        const res = await llm.generateStructured({
          task: 'merge',
          messages,
          schema: aiMergeOutputSchema,
          schemaName: 'ai_merge',
          jsonSchema: schema,
        });
        totalTokensIn += res.tokens_in;
        totalTokensOut += res.tokens_out;
        handleChunkResult(res.data.operations, startPage);
      }
    } else {
      throw new MergeDocumentError(`Tipe berkas tidak didukung: ${doc.file_type}`, 422);
    }

    if (totalTokensIn > 0 || totalTokensOut > 0) {
      await logUsage(userId, db, {
        id: randomUUID(),
        action: 'merge',
        tokens_in: totalTokensIn,
        tokens_out: totalTokensOut,
      }).catch(() => {});
    }

    if (didTransitionToProcessing) {
      await transitionDocumentStatus(userId, db, documentId, 'ready');
    }

    if (allOperations.length === 0) {
      return {
        draft: null,
        operations_count: 0,
        truncated_add_nodes: truncatedAddNodes,
        message: 'Tidak ada konsep baru atau pelengkap yang perlu ditambahkan dari dokumen ini.',
      };
    }

    const saved = await createMergeDraftIdempotent(userId, db, {
      id: randomUUID(),
      session_id: doc.session_id,
      document_id: documentId,
      operations_json: allOperations,
    });

    if (!saved) {
      throw new MergeDocumentError('Gagal menyimpan draf penggabungan', 422);
    }

    const truncateNote =
      truncatedAddNodes > 0
        ? ` (${truncatedAddNodes} operasi add_node melebihi batas 60 dan dipotong.)`
        : '';

    return {
      draft: {
        id: saved.draft.id,
        user_id: saved.draft.user_id,
        session_id: saved.draft.session_id,
        document_id: saved.draft.document_id,
        operations_json: saved.draft.operations_json,
        status: saved.draft.status as 'pending' | 'applied' | 'rejected',
      },
      operations_count: saved.draft.operations_json.length,
      truncated_add_nodes: truncatedAddNodes,
      message: `Draf penggabungan berhasil dibuat.${truncateNote}`,
    };
  } catch (err) {
    if (totalTokensIn > 0 || totalTokensOut > 0) {
      await logUsage(userId, db, {
        id: randomUUID(),
        action: 'merge',
        tokens_in: totalTokensIn,
        tokens_out: totalTokensOut,
      }).catch(() => {});
    }
    const message =
      err instanceof Error ? err.message : 'Gagal menggabungkan dokumen ke peta konsep.';
    if (didTransitionToProcessing) {
      await transitionDocumentStatus(userId, db, documentId, 'failed', {
        errorMessage: message,
      }).catch(() => {});
    }
    throw err;
  }
}
