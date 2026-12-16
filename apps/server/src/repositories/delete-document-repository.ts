import type { DeleteDocumentPreviewResponse, DeleteDocumentResponse } from '@nodus/shared';
import { and, eq, inArray } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import {
  documents,
  links,
  mergeDrafts,
  nodes,
  nodeSources,
  questions,
  quizzes,
  sessions,
} from '../db/schema.js';
import { buildDocumentDeletePlan } from '../services/delete-document-plan.js';

type QueryClient = AppDatabase;

async function loadSessionDeleteInputs(userId: string, tx: QueryClient, sessionId: string) {
  const [sessionNodes, sessionSources, sessionLinks, sessionQuestions, pendingDrafts] =
    await Promise.all([
      tx
        .select()
        .from(nodes)
        .where(and(eq(nodes.session_id, sessionId), eq(nodes.user_id, userId))),
      tx
        .select()
        .from(nodeSources)
        .where(and(eq(nodeSources.session_id, sessionId), eq(nodeSources.user_id, userId))),
      tx
        .select({ id: links.id, from_node: links.from_node, to_node: links.to_node })
        .from(links)
        .where(and(eq(links.session_id, sessionId), eq(links.user_id, userId))),
      tx
        .select({ id: questions.id, node_id: questions.node_id })
        .from(questions)
        .where(and(eq(questions.session_id, sessionId), eq(questions.user_id, userId))),
      tx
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
        ),
    ]);

  return {
    nodes: sessionNodes,
    nodeSources: sessionSources,
    links: sessionLinks,
    questions: sessionQuestions,
    pendingDrafts,
  };
}

export async function getDocumentDeletePreviewInDb(
  userId: string,
  db: AppDatabase,
  documentId: string,
): Promise<DeleteDocumentPreviewResponse | null> {
  const docRows = await db
    .select({ doc: documents })
    .from(documents)
    .innerJoin(sessions, eq(documents.session_id, sessions.id))
    .where(
      and(
        eq(documents.id, documentId),
        eq(documents.user_id, userId),
        eq(sessions.user_id, userId),
      ),
    )
    .limit(1);

  const doc = docRows[0]?.doc;
  if (!doc) {
    return null;
  }

  const inputs = await loadSessionDeleteInputs(userId, db, doc.session_id);
  const plan = buildDocumentDeletePlan({
    documentId: doc.id,
    fileName: doc.file_name,
    ...inputs,
  });
  return plan.preview;
}

export type DeleteDocumentTxResult =
  | { kind: 'not_found' }
  | { kind: 'processing' }
  | { kind: 'deleted'; storagePath: string; response: DeleteDocumentResponse };

export async function deleteDocumentInTransaction(
  userId: string,
  db: AppDatabase,
  documentId: string,
): Promise<DeleteDocumentTxResult> {
  return db.transaction(async (tx) => {
    const docRows = await tx
      .select({ doc: documents })
      .from(documents)
      .innerJoin(sessions, eq(documents.session_id, sessions.id))
      .where(
        and(
          eq(documents.id, documentId),
          eq(documents.user_id, userId),
          eq(sessions.user_id, userId),
        ),
      )
      .limit(1);

    const doc = docRows[0]?.doc;
    if (!doc) {
      return { kind: 'not_found' };
    }
    if (doc.status === 'processing') {
      return { kind: 'processing' };
    }

    const inputs = await loadSessionDeleteInputs(
      userId,
      tx as unknown as QueryClient,
      doc.session_id,
    );
    const plan = buildDocumentDeletePlan({
      documentId: doc.id,
      fileName: doc.file_name,
      ...inputs,
    });

    for (const upd of plan.sourceReassignments) {
      await tx
        .update(nodes)
        .set({ source_doc_id: upd.source_doc_id, source_page: upd.source_page })
        .where(and(eq(nodes.id, upd.id), eq(nodes.user_id, userId)));
    }

    for (const upd of plan.hierarchyUpdates) {
      await tx
        .update(nodes)
        .set({ parent_id: upd.parent_id, level: upd.level })
        .where(and(eq(nodes.id, upd.id), eq(nodes.user_id, userId)));
    }

    if (plan.deleteQuestionIds.length > 0) {
      const deletedQuestionSet = new Set(plan.deleteQuestionIds);
      const sessionQuizzes = await tx
        .select()
        .from(quizzes)
        .where(and(eq(quizzes.session_id, doc.session_id), eq(quizzes.user_id, userId)));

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

    if (plan.invalidatedOtherDraftIds.length > 0) {
      await tx
        .update(mergeDrafts)
        .set({ status: 'rejected' })
        .where(
          and(
            inArray(mergeDrafts.id, plan.invalidatedOtherDraftIds),
            eq(mergeDrafts.user_id, userId),
          ),
        );
    }

    if (plan.deleteNodeIds.length > 0) {
      await tx
        .delete(nodes)
        .where(and(inArray(nodes.id, plan.deleteNodeIds), eq(nodes.user_id, userId)));
    }

    const deletedDocs = await tx
      .delete(documents)
      .where(and(eq(documents.id, doc.id), eq(documents.user_id, userId)))
      .returning();

    if (deletedDocs.length === 0) {
      return { kind: 'not_found' };
    }

    return {
      kind: 'deleted',
      storagePath: doc.storage_path,
      response: {
        ok: true,
        deleted_node_ids: plan.deleteNodeIds,
        retained_node_ids: plan.retainNodeIds,
        reparented_node_ids: plan.preview.nodes_to_reparent.map((n) => n.id),
        deleted_links_count: plan.preview.links_to_delete_count,
        deleted_questions_count: plan.deleteQuestionIds.length,
        invalidated_drafts_count: plan.invalidatedOtherDraftIds.length,
      },
    };
  });
}
