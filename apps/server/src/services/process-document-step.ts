import { randomUUID } from 'node:crypto';
import {
  aiMapOutputSchema,
  aiMergeOutputSchema,
  getAiMapJsonSchema,
  getAiMergeJsonSchema,
  MAX_NODES_PER_DOCUMENT,
  mergeOperationSchema,
  validateMergeOutput,
  type AiMapOutput,
  type DocumentStatus,
  type ExistingNodeRef,
  type MergeOperation,
} from '@nodus/shared';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { StorageProvider } from '../adapters/types.js';
import type { AppEnv } from '../config/env.js';
import type { AppDatabase } from '../db/index.js';
import { documents } from '../db/schema.js';
import {
  countPdfPages,
  extractTextDocument,
  prepareImageDataUrl,
  validatePdfForMultimodal,
  type ExtractedChunk,
  type MultimodalPageImage,
} from '../extractors/index.js';
import { PdfjsPageRenderer, type PdfPageRenderer } from '../extractors/pdf-renderer.js';
import { tryExtractPdfText } from '../extractors/pdf-text.js';
import {
  LlmValidationError,
  buildExtractContinuationPrompt,
  buildExtractMapPrompt,
  buildMergePrompt,
  buildMultimodalContinuationPrompt,
  buildMultimodalMapPrompt,
  buildMultimodalMergePrompt,
  type LlmService,
} from '../llm/index.js';
import {
  ALLOWED_DOCUMENT_TRANSITIONS,
  createMergeDraftIdempotent,
  getDocumentById,
  listNodesBySession,
  logUsage,
  saveGeneratedMapInTransaction,
  transitionDocumentStatus,
  type DocumentRow,
} from '../repositories/index.js';
import { serializeCompactExistingMap } from './merge-document.js';
import { formatSuggestedTitleFromFileName } from './split-document-session.js';
import { mergeChunkOperationsIntoMap } from './process-document.js';

const MAX_PARTIAL_STATE_BYTES = 512 * 1024;
const PDF_PAGES_PER_BATCH = 8;

const textChunkArtifactSchema = z.array(
  z.object({
    index: z.number().int().min(0),
    page: z.number().int().min(1),
    text: z.string(),
  }),
);

const pdfBatchSchema = z.object({
  startPage: z.number().int().min(1),
  endPage: z.number().int().min(1),
});

const partialStateSchema = z.object({
  mode: z.enum(['extract', 'merge']),
  source_kind: z.enum(['text', 'pdf', 'image']),
  page_count: z.number().int().min(1),
  chunks_storage_path: z.string().min(1).optional(),
  pdf_batches: z.array(pdfBatchSchema).optional(),
  llm_calls_used: z.number().int().min(0),
  map_result: aiMapOutputSchema.optional(),
  merge_ops: z.array(mergeOperationSchema).optional(),
  truncated_add_nodes: z.number().int().min(0).optional(),
});

type PartialState = z.infer<typeof partialStateSchema>;

export class ProcessStepError extends Error {
  readonly status: 400 | 404 | 409 | 422 | 429;

  constructor(status: 400 | 404 | 409 | 422 | 429, message: string) {
    super(message);
    this.name = 'ProcessStepError';
    this.status = status;
  }
}

export interface ProcessDocumentStepResult {
  done: boolean;
  mode: 'extract' | 'merge';
  document: DocumentRow;
  completed_chunks: number;
  total_chunks: number;
  nodes_created?: number;
  links_created?: number;
  operations_count?: number;
  suggested_session_title?: string;
  draft?: unknown;
  message?: string;
}

function serializePartialState(state: PartialState): Record<string, unknown> {
  const validated = partialStateSchema.parse(state);
  const raw = JSON.stringify(validated);
  if (Buffer.byteLength(raw, 'utf8') > MAX_PARTIAL_STATE_BYTES) {
    throw new ProcessStepError(
      422,
      'Ukuran status pemrosesan sementara melebihi batas yang diizinkan.',
    );
  }
  return validated as unknown as Record<string, unknown>;
}

function buildChunksArtifactPath(storagePath: string): string {
  return `${storagePath}.chunks.json`;
}

async function releaseLockOnError(
  userId: string,
  db: AppDatabase,
  documentId: string,
  message: string,
): Promise<void> {
  await db
    .update(documents)
    .set({ processing_lock_until: null })
    .where(and(eq(documents.id, documentId), eq(documents.user_id, userId)))
    .catch(() => {});
  await transitionDocumentStatus(userId, db, documentId, 'failed', {
    errorMessage: message,
  }).catch(() => {});
}

export async function processDocumentStep(params: {
  userId: string;
  db: AppDatabase;
  storage: StorageProvider;
  llm: LlmService;
  env: AppEnv;
  sessionId: string;
  documentId: string;
  expectedChunk?: number;
  pdfRenderer?: PdfPageRenderer;
  nowFn?: () => Date;
}): Promise<ProcessDocumentStepResult> {
  const {
    userId,
    db,
    storage,
    llm,
    env,
    sessionId,
    documentId,
    expectedChunk,
    pdfRenderer = new PdfjsPageRenderer(),
    nowFn = () => new Date(),
  } = params;

  const now = nowFn();
  const lockUntil = new Date(now.getTime() + env.PROCESSING_LOCK_TTL_SECONDS * 1000);

  // 1. Klaim langkah berikutnya secara atomik dengan lease lock
  const claim = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(documents)
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.user_id, userId),
          eq(documents.session_id, sessionId),
        ),
      )
      .for('update')
      .limit(1);

    const doc = rows[0];
    if (!doc) {
      throw new ProcessStepError(404, 'Dokumen tidak ditemukan');
    }

    if (doc.status === 'ready') {
      return { kind: 'already_ready' as const, doc };
    }

    if (expectedChunk !== undefined && expectedChunk < doc.completed_chunks) {
      return { kind: 'idempotent_replay' as const, doc };
    }

    if (expectedChunk !== undefined && expectedChunk > doc.completed_chunks) {
      throw new ProcessStepError(
        409,
        'Urutan bagian dokumen tidak sesuai. Silakan muat ulang status terbaru.',
      );
    }

    if (doc.processing_lock_until && doc.processing_lock_until.getTime() > now.getTime()) {
      throw new ProcessStepError(
        409,
        'Dokumen sedang diproses oleh permintaan lain. Silakan coba lagi sebentar.',
      );
    }

    if (doc.status !== 'processing') {
      const allowed = ALLOWED_DOCUMENT_TRANSITIONS[doc.status as DocumentStatus] ?? [];
      if (!allowed.includes('processing')) {
        throw new ProcessStepError(409, `Dokumen berstatus "${doc.status}" tidak dapat diproses.`);
      }
    }

    const updated = await tx
      .update(documents)
      .set({
        status: 'processing',
        error_message: null,
        processing_lock_until: lockUntil,
      })
      .where(and(eq(documents.id, doc.id), eq(documents.user_id, userId)))
      .returning();

    return { kind: 'claimed' as const, doc: updated[0] ?? doc };
  });

  if (claim.kind === 'already_ready') {
    const mode =
      (claim.doc.partial_state_json as { mode?: 'extract' | 'merge' } | null)?.mode ?? 'extract';
    return {
      done: true,
      mode,
      document: claim.doc,
      completed_chunks: claim.doc.completed_chunks,
      total_chunks: claim.doc.total_chunks,
    };
  }

  if (claim.kind === 'idempotent_replay') {
    const state = claim.doc.partial_state_json as { mode?: 'extract' | 'merge' } | null;
    return {
      done: false,
      mode: state?.mode ?? 'extract',
      document: claim.doc,
      completed_chunks: claim.doc.completed_chunks,
      total_chunks: claim.doc.total_chunks,
    };
  }

  let doc = claim.doc;

  try {
    // 2. Persiapan awal sekali saja (ketika total_chunks === 0 atau partial_state_json belum ada)
    let state: PartialState | null = doc.partial_state_json
      ? partialStateSchema.parse(doc.partial_state_json)
      : null;

    if (doc.total_chunks === 0 || !state) {
      const existingNodes = await listNodesBySession(userId, db, sessionId);
      const mode: 'extract' | 'merge' = existingNodes.length > 0 ? 'merge' : 'extract';

      const bytes = await storage.get(doc.storage_path);
      if (!bytes) {
        throw new ProcessStepError(400, 'Berkas dokumen tidak ditemukan di penyimpanan.');
      }

      let sourceKind: 'text' | 'pdf' | 'image';
      let pageCount = 1;
      let totalChunks = 1;
      let chunksStoragePath: string | undefined;
      let pdfBatches: Array<{ startPage: number; endPage: number }> | undefined;

      if (doc.file_type === 'txt' || doc.file_type === 'docx' || doc.file_type === 'pptx') {
        sourceKind = 'text';
        const extracted = await extractTextDocument(doc.file_type, bytes, {
          maxPages: env.MAX_UPLOAD_PAGES,
          chunkTargetChars: env.CHUNK_TARGET_CHARS,
          charsPerPage: env.CHARS_PER_PAGE,
          maxDocxUncompressedBytes: env.MAX_DOCX_UNCOMPRESSED_BYTES,
        });
        pageCount = extracted.pageCount;
        totalChunks = extracted.chunks.length;
        if (totalChunks > env.MAX_CHUNKS_PER_DOCUMENT) {
          throw new ProcessStepError(
            422,
            `Jumlah bagian dokumen (${totalChunks}) melebihi batas maksimal ${env.MAX_CHUNKS_PER_DOCUMENT} bagian.`,
          );
        }
        chunksStoragePath = buildChunksArtifactPath(doc.storage_path);
        await storage.put(
          chunksStoragePath,
          new TextEncoder().encode(JSON.stringify(extracted.chunks)),
        );
      } else if (doc.file_type === 'image') {
        sourceKind = 'image';
        pageCount = 1;
        totalChunks = 1;
      } else if (doc.file_type === 'pdf') {
        validatePdfForMultimodal(doc.id, bytes, env.MAX_UPLOAD_PAGES);
        const pdfText = params.pdfRenderer
          ? null
          : await tryExtractPdfText(bytes, {
              maxPages: env.MAX_UPLOAD_PAGES,
              chunkTargetChars: env.CHUNK_TARGET_CHARS,
              charsPerPage: env.CHARS_PER_PAGE,
            });

        if (pdfText) {
          sourceKind = 'text';
          pageCount = pdfText.pageCount;
          totalChunks = pdfText.chunks.length;
          if (totalChunks > env.MAX_CHUNKS_PER_DOCUMENT) {
            throw new ProcessStepError(
              422,
              `Jumlah bagian dokumen (${totalChunks}) melebihi batas maksimal ${env.MAX_CHUNKS_PER_DOCUMENT} bagian.`,
            );
          }
          chunksStoragePath = buildChunksArtifactPath(doc.storage_path);
          await storage.put(
            chunksStoragePath,
            new TextEncoder().encode(JSON.stringify(pdfText.chunks)),
          );
        } else {
          sourceKind = 'pdf';
          pageCount = countPdfPages(bytes);
          pdfBatches = [];
          for (let start = 1; start <= pageCount; start += PDF_PAGES_PER_BATCH) {
            pdfBatches.push({
              startPage: start,
              endPage: Math.min(pageCount, start + PDF_PAGES_PER_BATCH - 1),
            });
          }
          totalChunks = pdfBatches.length;
          if (totalChunks > env.MAX_CHUNKS_PER_DOCUMENT) {
            throw new ProcessStepError(
              422,
              `Jumlah batch halaman PDF (${totalChunks}) melebihi batas maksimal ${env.MAX_CHUNKS_PER_DOCUMENT}.`,
            );
          }
        }
      } else {
        throw new ProcessStepError(422, `Tipe berkas tidak didukung: ${doc.file_type}`);
      }

      state = {
        mode,
        source_kind: sourceKind,
        page_count: pageCount,
        ...(chunksStoragePath ? { chunks_storage_path: chunksStoragePath } : {}),
        ...(pdfBatches ? { pdf_batches: pdfBatches } : {}),
        llm_calls_used: 0,
        ...(mode === 'merge' ? { merge_ops: [], truncated_add_nodes: 0 } : {}),
      };

      const updatedPrep = await db
        .update(documents)
        .set({
          page_count: pageCount,
          total_chunks: totalChunks,
          completed_chunks: 0,
          partial_state_json: serializePartialState(state),
        })
        .where(and(eq(documents.id, doc.id), eq(documents.user_id, userId)))
        .returning();
      doc = updatedPrep[0] ?? doc;
    }

    const totalChunks = doc.total_chunks;
    const chunkIdx = doc.completed_chunks;

    // 3. Langkah penggabungan akhir (ketika semua chunk LLM sudah selesai)
    if (chunkIdx >= totalChunks) {
      if (state.mode === 'extract') {
        if (!state.map_result) {
          throw new ProcessStepError(422, 'Hasil ekstraksi peta konsep kosong.');
        }
        const finalMap = aiMapOutputSchema.parse(state.map_result);
        const saved = await saveGeneratedMapInTransaction(userId, db, {
          sessionId,
          documentId: doc.id,
          map: finalMap,
        });
        if (!saved) {
          throw new ProcessStepError(404, 'Dokumen tidak ditemukan');
        }

        if (state.chunks_storage_path) {
          await storage.delete(state.chunks_storage_path).catch(() => {});
        }
        await db
          .update(documents)
          .set({ partial_state_json: null, processing_lock_until: null })
          .where(and(eq(documents.id, doc.id), eq(documents.user_id, userId)));
        const readyDoc = await transitionDocumentStatus(userId, db, doc.id, 'ready', {
          pageCount: state.page_count,
        });

        return {
          done: true,
          mode: 'extract',
          document: readyDoc ?? doc,
          completed_chunks: totalChunks,
          total_chunks: totalChunks,
          nodes_created: saved.nodesCreated,
          links_created: saved.linksCreated,
        };
      }

      // Mode merge: simpan draf penggabungan
      const ops = state.merge_ops ?? [];
      const truncatedAddNodes = state.truncated_add_nodes ?? 0;

      let suggestedSessionTitle: string | undefined;
      if (ops.length === 0) {
        suggestedSessionTitle = formatSuggestedTitleFromFileName(doc.file_name);
        if (state.chunks_storage_path) {
          try {
            const rawChunks = await storage.get(state.chunks_storage_path);
            if (rawChunks) {
              const parsedChunks = JSON.parse(Buffer.from(rawChunks).toString('utf8')) as Array<{
                text?: string;
              }>;
              const preview = parsedChunks
                .map((c) => c.text ?? '')
                .join('\n\n')
                .trim()
                .slice(0, 1500);
              if (preview.length > 0) {
                suggestedSessionTitle = await llm.suggestSessionTitle(preview);
              }
            }
          } catch {
            // Gunakan fallback dari nama file jika gagal mengambil pratinjau/LLM
          }
        }
      }

      if (state.chunks_storage_path) {
        await storage.delete(state.chunks_storage_path).catch(() => {});
      }
      await db
        .update(documents)
        .set({ partial_state_json: null, processing_lock_until: null })
        .where(and(eq(documents.id, doc.id), eq(documents.user_id, userId)));
      const readyDoc = await transitionDocumentStatus(userId, db, doc.id, 'ready', {
        pageCount: state.page_count,
      });

      if (ops.length === 0) {
        return {
          done: true,
          mode: 'merge',
          document: readyDoc ?? doc,
          completed_chunks: totalChunks,
          total_chunks: totalChunks,
          operations_count: 0,
          suggested_session_title: suggestedSessionTitle,
          draft: null,
          message: 'Tidak ada konsep baru atau pelengkap yang perlu ditambahkan dari dokumen ini.',
        };
      }

      const savedDraft = await createMergeDraftIdempotent(userId, db, {
        id: randomUUID(),
        session_id: sessionId,
        document_id: doc.id,
        operations_json: ops,
      });
      if (!savedDraft) {
        throw new ProcessStepError(422, 'Gagal menyimpan draf penggabungan.');
      }

      const truncateNote =
        truncatedAddNodes > 0
          ? ` (${truncatedAddNodes} operasi add_node melebihi batas ${MAX_NODES_PER_DOCUMENT} dan dipotong.)`
          : '';

      return {
        done: true,
        mode: 'merge',
        document: readyDoc ?? doc,
        completed_chunks: totalChunks,
        total_chunks: totalChunks,
        operations_count: savedDraft.draft.operations_json.length,
        draft: {
          id: savedDraft.draft.id,
          user_id: savedDraft.draft.user_id,
          session_id: savedDraft.draft.session_id,
          document_id: savedDraft.draft.document_id,
          operations_json: savedDraft.draft.operations_json,
          status: savedDraft.draft.status,
        },
        message: `Draf penggabungan berhasil dibuat.${truncateNote}`,
      };
    }

    // 4. Proses tepat 1 chunk (chunkIdx)
    if (state.llm_calls_used >= env.MAX_LLM_CALLS_PER_DOCUMENT) {
      throw new ProcessStepError(
        429,
        `Batas maksimal panggilan AI per dokumen (${env.MAX_LLM_CALLS_PER_DOCUMENT}) tercapai.`,
      );
    }

    let textChunk: ExtractedChunk | null = null;
    let multimodalImages: MultimodalPageImage[] | null = null;
    let chunkStartPage = 1;

    if (state.source_kind === 'text' && state.chunks_storage_path) {
      const rawChunks = await storage.get(state.chunks_storage_path);
      if (!rawChunks) {
        throw new ProcessStepError(
          422,
          'Cache potongan teks dokumen hilang. Silakan unggah ulang.',
        );
      }
      const parsedChunks = textChunkArtifactSchema.parse(
        JSON.parse(new TextDecoder().decode(rawChunks)),
      );
      textChunk = parsedChunks[chunkIdx] ?? null;
      if (!textChunk) {
        throw new ProcessStepError(422, 'Potongan teks dokumen tidak ditemukan.');
      }
      chunkStartPage = textChunk.page;
    } else if (state.source_kind === 'image') {
      const bytes = await storage.get(doc.storage_path);
      if (!bytes) {
        throw new ProcessStepError(400, 'Berkas gambar tidak ditemukan di penyimpanan.');
      }
      const prepared = prepareImageDataUrl(bytes, env.MAX_UPLOAD_BYTES, env.MAX_IMAGE_DIMENSION);
      multimodalImages = [{ page: 1, mimeType: prepared.mimeType, dataUrl: prepared.dataUrl }];
      chunkStartPage = 1;
    } else if (state.source_kind === 'pdf' && state.pdf_batches) {
      const batch = state.pdf_batches[chunkIdx];
      if (!batch) {
        throw new ProcessStepError(422, 'Rentang halaman PDF tidak ditemukan.');
      }
      const bytes = await storage.get(doc.storage_path);
      if (!bytes) {
        throw new ProcessStepError(400, 'Berkas PDF tidak ditemukan di penyimpanan.');
      }
      const rendered = await pdfRenderer.renderPages(bytes, {
        maxPages: env.MAX_UPLOAD_PAGES,
        scale: env.PDF_RENDER_SCALE,
        maxPixelsPerPage: env.PDF_MAX_RENDER_PIXELS,
        maxDimension: env.MAX_IMAGE_DIMENSION,
        startPage: batch.startPage,
        endPage: batch.endPage,
      });
      multimodalImages = rendered.pages;
      chunkStartPage = batch.startPage;
    }

    let stepTokensIn = 0;
    let stepTokensOut = 0;
    let attemptsUsed = 1;

    if (state.mode === 'extract') {
      let nextMap: AiMapOutput;

      if (chunkIdx === 0) {
        const res = await llm.generateStructured({
          task: 'extract',
          messages: textChunk
            ? buildExtractMapPrompt(textChunk.text)
            : buildMultimodalMapPrompt(multimodalImages ?? []),
          schema: aiMapOutputSchema,
          schemaName: 'ai_map',
          jsonSchema: getAiMapJsonSchema() as Record<string, unknown>,
          temperature: 0.2,
        });
        stepTokensIn = res.tokens_in;
        stepTokensOut = res.tokens_out;
        attemptsUsed = res.attempts;
        nextMap = res.data;
      } else {
        const currentMap = state.map_result!;
        const remainingBudget = Math.max(0, MAX_NODES_PER_DOCUMENT - currentMap.nodes.length);
        const existingSummary = JSON.stringify(
          currentMap.nodes.map((n) => ({
            id: n.temp_id,
            parent_id: n.parent_temp_id,
            label: n.label,
            page: n.source.page,
          })),
        );
        const res = await llm.generateStructured({
          task: 'merge',
          messages: textChunk
            ? buildExtractContinuationPrompt(
                existingSummary,
                remainingBudget,
                textChunk.text,
                textChunk.page,
              )
            : buildMultimodalContinuationPrompt(
                existingSummary,
                remainingBudget,
                multimodalImages ?? [],
              ),
          schema: aiMergeOutputSchema,
          schemaName: 'ai_merge',
          jsonSchema: getAiMergeJsonSchema() as Record<string, unknown>,
          temperature: 0.2,
        });
        stepTokensIn = res.tokens_in;
        stepTokensOut = res.tokens_out;
        attemptsUsed = res.attempts;
        nextMap = mergeChunkOperationsIntoMap(currentMap, res.data.operations, chunkIdx);
      }

      state = {
        ...state,
        llm_calls_used: state.llm_calls_used + attemptsUsed,
        map_result: nextMap,
      };
    } else {
      // Mode merge: gabungkan ke peta yang ada
      const existingNodes = await listNodesBySession(userId, db, sessionId);
      const compactMap = serializeCompactExistingMap(existingNodes);
      const accumulatedOps: MergeOperation[] = [...(state.merge_ops ?? [])];
      const knownNodeRefs: ExistingNodeRef[] = [
        ...existingNodes.map((n) => ({ id: n.id, edited_by_user: n.edited_by_user })),
        ...accumulatedOps
          .filter((o): o is Extract<MergeOperation, { type: 'add_node' }> => o.type === 'add_node')
          .map((o) => ({ id: o.temp_id, edited_by_user: false })),
      ];
      let addNodeCount = accumulatedOps.filter((o) => o.type === 'add_node').length;
      let truncatedAddNodes = state.truncated_add_nodes ?? 0;

      const remainingBudget = Math.max(0, MAX_NODES_PER_DOCUMENT - addNodeCount);
      const tempIdPrefix = `m${chunkIdx + 1}_`;
      const promptOpts = {
        existingNodesJson: compactMap,
        remainingAddNodeBudget: remainingBudget,
        startPage: chunkStartPage,
        tempIdPrefix,
      };

      const res = await llm.generateStructured({
        task: 'merge',
        messages: textChunk
          ? buildMergePrompt(promptOpts, textChunk.text)
          : buildMultimodalMergePrompt(promptOpts, multimodalImages ?? []),
        schema: aiMergeOutputSchema,
        schemaName: 'ai_merge',
        jsonSchema: getAiMergeJsonSchema() as Record<string, unknown>,
        temperature: 0.2,
      });
      stepTokensIn = res.tokens_in;
      stepTokensOut = res.tokens_out;
      attemptsUsed = res.attempts;

      // Normalisasi referensi label -> id jika model menulis label simpul alih-alih UUID
      const knownIds = new Set(knownNodeRefs.map((n) => n.id));
      for (const op of res.data.operations) {
        if (op.type === 'add_node') {
          knownIds.add(op.temp_id);
        }
      }
      const labelCounts = new Map<string, number>();
      const labelCandidates = new Map<string, string>();
      const registerLabel = (label: string, id: string) => {
        const key = label.trim().toLowerCase();
        if (!key) {
          return;
        }
        labelCounts.set(key, (labelCounts.get(key) ?? 0) + 1);
        labelCandidates.set(key, id);
      };
      for (const n of existingNodes) {
        registerLabel(n.label, n.id);
      }
      for (const op of accumulatedOps) {
        if (op.type === 'add_node') {
          registerLabel(op.label, op.temp_id);
        }
      }
      for (const op of res.data.operations) {
        if (op.type === 'add_node') {
          registerLabel(op.label, op.temp_id);
        }
      }
      const resolveRef = (ref: string): string => {
        if (knownIds.has(ref)) {
          return ref;
        }
        const key = ref.trim().toLowerCase();
        if (labelCounts.get(key) === 1) {
          return labelCandidates.get(key) ?? ref;
        }
        return ref;
      };
      const normalizedOps: MergeOperation[] = res.data.operations.map((op) => {
        if (op.type === 'add_node') {
          return { ...op, parent_id: resolveRef(op.parent_id) };
        }
        if (op.type === 'extend_detail') {
          return { ...op, node_id: resolveRef(op.node_id) };
        }
        if (op.type === 'merge_into') {
          return { ...op, target_node_id: resolveRef(op.target_node_id) };
        }
        if (op.type === 'add_link') {
          return { ...op, from: resolveRef(op.from), to: resolveRef(op.to) };
        }
        return op;
      });

      let validation = validateMergeOutput({ operations: normalizedOps }, knownNodeRefs);
      if (!validation.success) {
        // Buang operasi yang merujuk node_id/parent_id yang tidak ada di peta (mis. saat materi berbeda topik)
        const filteredOps = normalizedOps.filter((op) => {
          if (op.type === 'add_node') {
            return knownIds.has(op.parent_id);
          }
          if (op.type === 'extend_detail') {
            return knownIds.has(op.node_id);
          }
          if (op.type === 'merge_into') {
            return knownIds.has(op.target_node_id);
          }
          if (op.type === 'add_link') {
            return knownIds.has(op.from) && knownIds.has(op.to);
          }
          return true;
        });
        validation = validateMergeOutput({ operations: filteredOps }, knownNodeRefs);
        if (!validation.success) {
          throw new LlmValidationError(validation.errors.join('; '));
        }
      }

      for (const op of validation.data.operations) {
        if (op.type === 'add_node') {
          if (addNodeCount >= MAX_NODES_PER_DOCUMENT) {
            truncatedAddNodes += 1;
            continue;
          }
          addNodeCount += 1;
          accumulatedOps.push({
            ...op,
            source: { page: Math.max(1, op.source.page || chunkStartPage), doc_id: documentId },
          });
          continue;
        }
        if (op.type === 'extend_detail') {
          accumulatedOps.push({
            ...op,
            source: {
              page: Math.max(1, op.source?.page || chunkStartPage),
              doc_id: documentId,
            },
          });
          continue;
        }
        if (op.type === 'merge_into') {
          accumulatedOps.push({
            ...op,
            source: { page: Math.max(1, op.source.page || chunkStartPage), doc_id: documentId },
          });
          continue;
        }
        accumulatedOps.push(op);
      }

      state = {
        ...state,
        llm_calls_used: state.llm_calls_used + attemptsUsed,
        merge_ops: accumulatedOps,
        truncated_add_nodes: truncatedAddNodes,
      };
    }

    if (stepTokensIn > 0 || stepTokensOut > 0) {
      await logUsage(userId, db, {
        id: randomUUID(),
        action: state.mode === 'extract' ? 'process_document_step' : 'merge_step',
        tokens_in: stepTokensIn,
        tokens_out: stepTokensOut,
      }).catch(() => {});
    }

    const nextCompleted = chunkIdx + 1;
    const savedStep = await db
      .update(documents)
      .set({
        completed_chunks: nextCompleted,
        partial_state_json: serializePartialState(state),
        processing_lock_until: null,
      })
      .where(and(eq(documents.id, doc.id), eq(documents.user_id, userId)))
      .returning();

    return {
      done: false,
      mode: state.mode,
      document: savedStep[0] ?? doc,
      completed_chunks: nextCompleted,
      total_chunks: totalChunks,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Gagal memproses dokumen.';
    await releaseLockOnError(userId, db, documentId, message);
    throw error;
  }
}

/**
 * Menjalankan seluruh langkah pemrosesan dokumen secara berurutan (dipakai mode local
 * atau saat klien memanggil /process tanpa expected_chunk).
 */
export async function runDocumentStepsToCompletion(params: {
  userId: string;
  db: AppDatabase;
  storage: StorageProvider;
  llm: LlmService;
  env: AppEnv;
  sessionId: string;
  documentId: string;
  pdfRenderer?: PdfPageRenderer;
}): Promise<ProcessDocumentStepResult> {
  let current = await getDocumentById(params.userId, params.db, params.documentId);
  if (!current || current.session_id !== params.sessionId) {
    throw new ProcessStepError(404, 'Dokumen tidak ditemukan');
  }

  let safetyIterations = 0;
  const maxIterations = params.env.MAX_CHUNKS_PER_DOCUMENT + 3;

  while (safetyIterations < maxIterations) {
    safetyIterations++;
    const stepRes = await processDocumentStep({
      ...params,
      expectedChunk: current.completed_chunks,
    });
    if (stepRes.done) {
      return stepRes;
    }
    current = stepRes.document;
  }

  throw new ProcessStepError(422, 'Pemrosesan dokumen melebihi batas langkah maksimal.');
}
