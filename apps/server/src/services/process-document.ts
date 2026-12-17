import { randomUUID } from 'node:crypto';
import {
  MAX_DETAIL_CHARS,
  MAX_NODES_PER_DOCUMENT,
  aiMapOutputSchema,
  aiMergeOutputSchema,
  getAiMapJsonSchema,
  getAiMergeJsonSchema,
  type AiMapOutput,
  type MergeOperation,
} from '@nodus/shared';
import type { StorageProvider } from '../adapters/types.js';
import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/index.js';
import {
  ExtractionError,
  extractTextDocument,
  prepareImageDataUrl,
  type MultimodalPageImage,
} from '../extractors/index.js';
import { PdfjsPageRenderer, type PdfPageRenderer } from '../extractors/pdf-renderer.js';
import {
  LlmValidationError,
  buildExtractContinuationPrompt,
  buildExtractMapPrompt,
  buildMultimodalContinuationPrompt,
  buildMultimodalMapPrompt,
  type LlmService,
} from '../llm/index.js';
import {
  getDocumentById,
  logUsage,
  saveGeneratedMapInTransaction,
  transitionDocumentStatus,
  type DocumentRow,
} from '../repositories/index.js';

export const PDF_PAGES_PER_BATCH = 8;

export interface ProcessProgress {
  completedChunks: number;
  totalChunks: number;
}

export interface ProcessDocumentParams {
  userId: string;
  db: AppDatabase;
  storage: StorageProvider;
  llm: LlmService;
  env: AppEnv;
  documentId: string;
  pdfRenderer?: PdfPageRenderer;
  onProgress?: (progress: ProcessProgress) => void | Promise<void>;
}

export interface ProcessDocumentResult {
  document: DocumentRow;
  nodesCreated: number;
  linksCreated: number;
  progress: ProcessProgress;
  tokensIn: number;
  tokensOut: number;
}

export class DocumentNotFoundError extends Error {
  constructor() {
    super('Dokumen tidak ditemukan');
    this.name = 'DocumentNotFoundError';
  }
}

function summarizeNodesForPrompt(map: AiMapOutput): string {
  return JSON.stringify(
    map.nodes.map((n) => ({
      id: n.temp_id,
      parent_id: n.parent_temp_id,
      label: n.label,
      page: n.source.page,
    })),
  );
}

export function mergeChunkOperationsIntoMap(
  baseMap: AiMapOutput,
  operations: readonly MergeOperation[],
  chunkIndex: number,
): AiMapOutput {
  const nodes = baseMap.nodes.map((n) => ({ ...n, source: { ...n.source } }));
  const links = baseMap.links.map((l) => ({ ...l }));

  const tempIdRemap = new Map<string, string>();
  const existingIds = new Set(nodes.map((n) => n.temp_id));

  for (const op of operations) {
    if (op.type === 'add_node') {
      const namespaced = `c${chunkIndex}_${op.temp_id}`;
      if (existingIds.has(namespaced)) {
        throw new LlmValidationError(`Konflik temp_id antar-chunk: ${namespaced}`);
      }
      tempIdRemap.set(op.temp_id, namespaced);
      existingIds.add(namespaced);
    }
  }

  const resolveId = (id: string) => tempIdRemap.get(id) ?? id;

  for (const op of operations) {
    switch (op.type) {
      case 'add_node': {
        if (nodes.length >= MAX_NODES_PER_DOCUMENT) {
          throw new LlmValidationError(
            `Penambahan simpul melebihi batas maksimal ${MAX_NODES_PER_DOCUMENT} simpul per dokumen.`,
          );
        }
        nodes.push({
          temp_id: resolveId(op.temp_id),
          parent_temp_id: resolveId(op.parent_id),
          label: op.label,
          detail: op.detail,
          source: { page: op.source.page },
        });
        break;
      }
      case 'add_link': {
        links.push({
          from: resolveId(op.from),
          to: resolveId(op.to),
          label: op.label,
        });
        break;
      }
      case 'extend_detail': {
        const target = nodes.find((n) => n.temp_id === resolveId(op.node_id));
        if (target) {
          const combined = `${target.detail} ${op.additional_detail}`.trim();
          target.detail = combined.slice(0, MAX_DETAIL_CHARS);
        }
        break;
      }
      case 'merge_into': {
        if (op.additional_detail) {
          const target = nodes.find((n) => n.temp_id === resolveId(op.target_node_id));
          if (target) {
            const combined = `${target.detail} ${op.additional_detail}`.trim();
            target.detail = combined.slice(0, MAX_DETAIL_CHARS);
          }
        }
        break;
      }
    }
  }

  return aiMapOutputSchema.parse({ nodes, links });
}

function batchPages(
  pages: readonly MultimodalPageImage[],
  batchSize: number,
): MultimodalPageImage[][] {
  const batches: MultimodalPageImage[][] = [];
  for (let i = 0; i < pages.length; i += batchSize) {
    batches.push(pages.slice(i, i + batchSize));
  }
  return batches;
}

export async function processDocument(
  params: ProcessDocumentParams,
): Promise<ProcessDocumentResult> {
  const { userId, db, storage, llm, env, documentId } = params;
  const doc = await getDocumentById(userId, db, documentId);
  if (!doc) {
    throw new DocumentNotFoundError();
  }

  await transitionDocumentStatus(userId, db, documentId, 'processing');

  let tokensIn = 0;
  let tokensOut = 0;

  try {
    const bytes = await storage.get(doc.storage_path);
    if (!bytes) {
      throw new ExtractionError('Berkas dokumen tidak ditemukan di penyimpanan.');
    }

    let pageCount = 1;
    let mapResult: AiMapOutput;
    let totalChunks = 1;

    if (doc.file_type === 'txt' || doc.file_type === 'docx' || doc.file_type === 'pptx') {
      const extracted = await extractTextDocument(doc.file_type, bytes, {
        maxPages: env.MAX_UPLOAD_PAGES,
        chunkTargetChars: env.CHUNK_TARGET_CHARS,
        charsPerPage: env.CHARS_PER_PAGE,
        maxDocxUncompressedBytes: env.MAX_DOCX_UNCOMPRESSED_BYTES,
      });
      pageCount = extracted.pageCount;
      totalChunks = extracted.chunks.length;

      const firstChunk = extracted.chunks[0]!;
      const firstRes = await llm.generateStructured({
        task: 'extract',
        messages: buildExtractMapPrompt(firstChunk.text),
        schema: aiMapOutputSchema,
        schemaName: 'ai_map',
        jsonSchema: getAiMapJsonSchema() as Record<string, unknown>,
        temperature: 0.2,
      });
      tokensIn += firstRes.tokens_in;
      tokensOut += firstRes.tokens_out;
      mapResult = firstRes.data;
      await params.onProgress?.({ completedChunks: 1, totalChunks });

      for (let i = 1; i < extracted.chunks.length; i++) {
        const chunk = extracted.chunks[i]!;
        const remainingBudget = Math.max(0, MAX_NODES_PER_DOCUMENT - mapResult.nodes.length);
        const contRes = await llm.generateStructured({
          task: 'merge',
          messages: buildExtractContinuationPrompt(
            summarizeNodesForPrompt(mapResult),
            remainingBudget,
            chunk.text,
            chunk.page,
          ),
          schema: aiMergeOutputSchema,
          schemaName: 'ai_merge',
          jsonSchema: getAiMergeJsonSchema() as Record<string, unknown>,
          temperature: 0.2,
        });
        tokensIn += contRes.tokens_in;
        tokensOut += contRes.tokens_out;
        mapResult = mergeChunkOperationsIntoMap(mapResult, contRes.data.operations, i);
        await params.onProgress?.({ completedChunks: i + 1, totalChunks });
      }
    } else if (doc.file_type === 'image') {
      const prepared = prepareImageDataUrl(bytes, env.MAX_UPLOAD_BYTES, env.MAX_IMAGE_DIMENSION);
      pageCount = 1;
      totalChunks = 1;

      const res = await llm.generateStructured({
        task: 'extract',
        messages: buildMultimodalMapPrompt([{ page: 1, dataUrl: prepared.dataUrl }]),
        schema: aiMapOutputSchema,
        schemaName: 'ai_map',
        jsonSchema: getAiMapJsonSchema() as Record<string, unknown>,
        temperature: 0.2,
      });
      tokensIn += res.tokens_in;
      tokensOut += res.tokens_out;
      mapResult = res.data;
      await params.onProgress?.({ completedChunks: 1, totalChunks: 1 });
    } else if (doc.file_type === 'pdf') {
      const renderer = params.pdfRenderer ?? new PdfjsPageRenderer();
      const rendered = await renderer.renderPages(bytes, {
        maxPages: env.MAX_UPLOAD_PAGES,
        scale: env.PDF_RENDER_SCALE,
        maxPixelsPerPage: env.PDF_MAX_RENDER_PIXELS,
        maxDimension: env.MAX_IMAGE_DIMENSION,
      });
      pageCount = rendered.pageCount;

      const batches = batchPages(rendered.pages, PDF_PAGES_PER_BATCH);
      totalChunks = batches.length;

      const firstBatch = batches[0]!;
      const firstRes = await llm.generateStructured({
        task: 'extract',
        messages: buildMultimodalMapPrompt(firstBatch),
        schema: aiMapOutputSchema,
        schemaName: 'ai_map',
        jsonSchema: getAiMapJsonSchema() as Record<string, unknown>,
        temperature: 0.2,
      });
      tokensIn += firstRes.tokens_in;
      tokensOut += firstRes.tokens_out;
      mapResult = firstRes.data;
      await params.onProgress?.({ completedChunks: 1, totalChunks });

      for (let i = 1; i < batches.length; i++) {
        const batch = batches[i]!;
        const remainingBudget = Math.max(0, MAX_NODES_PER_DOCUMENT - mapResult.nodes.length);
        const contRes = await llm.generateStructured({
          task: 'merge',
          messages: buildMultimodalContinuationPrompt(
            summarizeNodesForPrompt(mapResult),
            remainingBudget,
            batch,
          ),
          schema: aiMergeOutputSchema,
          schemaName: 'ai_merge',
          jsonSchema: getAiMergeJsonSchema() as Record<string, unknown>,
          temperature: 0.2,
        });
        tokensIn += contRes.tokens_in;
        tokensOut += contRes.tokens_out;
        mapResult = mergeChunkOperationsIntoMap(mapResult, contRes.data.operations, i);
        await params.onProgress?.({ completedChunks: i + 1, totalChunks });
      }
    } else {
      throw new ExtractionError(`Tipe dokumen tidak didukung untuk diproses: ${doc.file_type}`);
    }

    const saved = await saveGeneratedMapInTransaction(userId, db, {
      sessionId: doc.session_id,
      documentId: doc.id,
      map: mapResult,
    });
    if (!saved) {
      throw new DocumentNotFoundError();
    }

    await logUsage(userId, db, {
      id: randomUUID(),
      action: 'process_document',
      tokens_in: tokensIn,
      tokens_out: tokensOut,
    });

    const readyDoc = await transitionDocumentStatus(userId, db, documentId, 'ready', {
      pageCount,
    });

    return {
      document: readyDoc ?? doc,
      nodesCreated: saved.nodesCreated,
      linksCreated: saved.linksCreated,
      progress: { completedChunks: totalChunks, totalChunks },
      tokensIn,
      tokensOut,
    };
  } catch (error) {
    if (tokensIn > 0 || tokensOut > 0) {
      await logUsage(userId, db, {
        id: randomUUID(),
        action: 'process_document',
        tokens_in: tokensIn,
        tokens_out: tokensOut,
      }).catch(() => {});
    }
    const message = error instanceof Error ? error.message : 'Gagal memproses dokumen.';
    await transitionDocumentStatus(userId, db, documentId, 'failed', {
      errorMessage: message,
    }).catch(() => {});
    throw error;
  }
}
