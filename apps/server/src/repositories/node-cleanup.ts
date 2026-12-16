import type { MergeOperation } from '@nodus/shared';
import { and, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { mergeDrafts, nodes, questions, quizzes } from '../db/schema.js';

export function mergeDraftReferencesDeletedNodes(
  operations: readonly MergeOperation[],
  nodeIds: ReadonlySet<string>,
): boolean {
  for (const op of operations) {
    if (op.type === 'add_node' && nodeIds.has(op.parent_id)) {
      return true;
    }
    if (op.type === 'add_link' && (nodeIds.has(op.from) || nodeIds.has(op.to))) {
      return true;
    }
    if (op.type === 'extend_detail' && nodeIds.has(op.node_id)) {
      return true;
    }
    if (op.type === 'merge_into' && nodeIds.has(op.target_node_id)) {
      return true;
    }
  }
  return false;
}

/**
 * Pembersih bersama di dalam transaksi saat simpul dihapus (dipakai Task 3.4 & Task 4.1):
 * - Menghapus soal kuis pada simpul terhapus dari `quizzes.question_ids` & `answers` (hapus kuis kosong)
 * - Menandai `rejected` draf merge pending yang merujuk simpul terhapus
 * - Menghapus baris `nodes` (memicu cascade pada `links`, `questions`, dan `node_sources`)
 */
export async function cleanupDeletedNodesInTransaction(
  tx: AppDatabase,
  params: {
    userId: string;
    sessionId: string;
    deleteNodeIds: readonly string[];
    excludeDocumentId?: string;
  },
): Promise<{ invalidatedDraftsCount: number }> {
  const { userId, sessionId, deleteNodeIds, excludeDocumentId } = params;
  if (deleteNodeIds.length === 0) {
    return { invalidatedDraftsCount: 0 };
  }

  const deletedNodeSet = new Set(deleteNodeIds);

  const affectedQuestions = await tx
    .select({ id: questions.id })
    .from(questions)
    .where(
      and(
        eq(questions.session_id, sessionId),
        eq(questions.user_id, userId),
        inArray(questions.node_id, [...deleteNodeIds]),
      ),
    );

  if (affectedQuestions.length > 0) {
    const deletedQuestionSet = new Set(affectedQuestions.map((q) => q.id));
    const sessionQuizzes = await tx
      .select()
      .from(quizzes)
      .where(and(eq(quizzes.session_id, sessionId), eq(quizzes.user_id, userId)));

    for (const quiz of sessionQuizzes) {
      const nextQuestionIds = quiz.question_ids.filter((qId) => !deletedQuestionSet.has(qId));
      if (nextQuestionIds.length === quiz.question_ids.length) {
        continue;
      }
      if (nextQuestionIds.length === 0) {
        await tx.delete(quizzes).where(and(eq(quizzes.id, quiz.id), eq(quizzes.user_id, userId)));
      } else {
        const nextAnswers = quiz.answers.filter((a) => !deletedQuestionSet.has(a.question_id));
        await tx
          .update(quizzes)
          .set({ question_ids: nextQuestionIds, answers: nextAnswers })
          .where(and(eq(quizzes.id, quiz.id), eq(quizzes.user_id, userId)));
      }
    }
  }

  const pendingDrafts = await tx
    .select({
      id: mergeDrafts.id,
      document_id: mergeDrafts.document_id,
      operations_json: mergeDrafts.operations_json,
    })
    .from(mergeDrafts)
    .where(
      and(
        eq(mergeDrafts.session_id, sessionId),
        eq(mergeDrafts.user_id, userId),
        eq(mergeDrafts.status, 'pending'),
      ),
    );

  const invalidatedDraftIds = pendingDrafts
    .filter(
      (d) =>
        d.document_id !== excludeDocumentId &&
        mergeDraftReferencesDeletedNodes(d.operations_json, deletedNodeSet),
    )
    .map((d) => d.id);

  if (invalidatedDraftIds.length > 0) {
    await tx
      .update(mergeDrafts)
      .set({ status: 'rejected' })
      .where(and(inArray(mergeDrafts.id, invalidatedDraftIds), eq(mergeDrafts.user_id, userId)));
  }

  await tx
    .delete(nodes)
    .where(and(inArray(nodes.id, [...deleteNodeIds]), eq(nodes.user_id, userId)));

  return { invalidatedDraftsCount: invalidatedDraftIds.length };
}
