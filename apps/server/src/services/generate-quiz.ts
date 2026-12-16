import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import {
  getAiQuizJsonSchema,
  normalizeQuestionText,
  validateQuizQuestionItem,
  type AiQuizQuestion,
  type GenerateQuizRequest,
  type PublicQuizQuestion,
  type QuestionType,
} from '@nodus/shared';
import type { AppDatabase } from '../db/index.js';
import type { LlmService } from '../llm/client.js';
import { buildQuizPrompt } from '../llm/prompts.js';
import {
  createQuestion,
  createQuiz,
  getSessionById,
  listAttemptsBySession,
  listNodesBySession,
  listQuestionsBySession,
  logUsage,
  type NodeRow,
} from '../repositories/index.js';

const MAX_ITEM_RETRIES = 2;
const MAX_PREVIOUS_QUESTIONS_CONTEXT = 50;
const QUIZ_TEMPERATURE = 0.8;

export class QuizGenerationError extends Error {
  constructor(
    message: string,
    public readonly statusCode: 400 | 404 | 502,
  ) {
    super(message);
    this.name = 'QuizGenerationError';
  }
}

export interface GenerateQuizResult {
  quiz_id: string;
  requested_count: number;
  generated_count: number;
  questions: PublicQuizQuestion[];
}

function collectSubtreeNodes(allNodes: readonly NodeRow[], rootNodeId: string): NodeRow[] | null {
  const byId = new Map(allNodes.map((n) => [n.id, n]));
  const root = byId.get(rootNodeId);
  if (!root) {
    return null;
  }

  const childrenById = new Map<string, NodeRow[]>();
  for (const node of allNodes) {
    if (node.parent_id) {
      const list = childrenById.get(node.parent_id) ?? [];
      list.push(node);
      childrenById.set(node.parent_id, list);
    }
  }

  const collected: NodeRow[] = [];
  const queue: NodeRow[] = [root];
  const visited = new Set<string>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (visited.has(current.id)) {
      continue;
    }
    visited.add(current.id);
    collected.push(current);
    const children = childrenById.get(current.id) ?? [];
    for (const child of children) {
      queue.push(child);
    }
  }

  return collected;
}

function shuffleOptionsWithKey(options: readonly string[]): string[] {
  const copy = [...options];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const temp = copy[i]!;
    copy[i] = copy[j]!;
    copy[j] = temp;
  }
  return copy;
}

export async function generateQuizForSession(params: {
  userId: string;
  sessionId: string;
  db: AppDatabase;
  llm: LlmService;
  request: GenerateQuizRequest;
}): Promise<GenerateQuizResult> {
  const { userId, sessionId, db, llm, request } = params;

  const session = await getSessionById(userId, db, sessionId);
  if (!session) {
    throw new QuizGenerationError('Sesi tidak ditemukan', 404);
  }

  const allNodes = await listNodesBySession(userId, db, sessionId);
  if (allNodes.length === 0) {
    throw new QuizGenerationError('Sesi belum memiliki peta konsep untuk dijadikan kuis', 400);
  }

  let targetNodes: NodeRow[];
  if (request.scope === 'subtree') {
    const subtree = collectSubtreeNodes(allNodes, request.root_node_id!);
    if (!subtree) {
      throw new QuizGenerationError('Simpul induk untuk scope subtree tidak ditemukan', 404);
    }
    targetNodes = subtree;
  } else {
    targetNodes = allNodes;
  }

  const existingQuestions = await listQuestionsBySession(userId, db, sessionId);
  const wrongCountByNode = new Map<string, number>();

  if (request.focus_weak_nodes) {
    const questionNodeById = new Map(existingQuestions.map((q) => [q.id, q.node_id]));
    const attempts = await listAttemptsBySession(userId, db, sessionId);
    for (const attempt of attempts) {
      for (const ans of attempt.answers) {
        if (!ans.is_correct) {
          const nodeId = questionNodeById.get(ans.question_id);
          if (nodeId) {
            wrongCountByNode.set(nodeId, (wrongCountByNode.get(nodeId) ?? 0) + 1);
          }
        }
      }
    }

    targetNodes = [...targetNodes].sort(
      (a, b) => (wrongCountByNode.get(b.id) ?? 0) - (wrongCountByNode.get(a.id) ?? 0),
    );
  }

  const validNodeIds = new Set(targetNodes.map((n) => n.id));
  const allowedTypes = new Set<QuestionType>(request.types);

  const previousQuestions = existingQuestions
    .slice(-MAX_PREVIOUS_QUESTIONS_CONTEXT)
    .map((q) => q.question);
  const seenQuestions = new Set(existingQuestions.map((q) => normalizeQuestionText(q.question)));

  const nodesContextJson = JSON.stringify(
    targetNodes.map((n) => ({
      id: n.id,
      label: n.label,
      detail: n.detail,
      ...(request.focus_weak_nodes && (wrongCountByNode.get(n.id) ?? 0) > 0
        ? { priority: 'sering_salah' }
        : {}),
    })),
  );

  const accepted: AiQuizQuestion[] = [];
  let retryFeedback: string[] = [];
  let totalTokensIn = 0;
  let totalTokensOut = 0;

  for (
    let attempt = 0;
    attempt <= MAX_ITEM_RETRIES && accepted.length < request.count;
    attempt += 1
  ) {
    const remaining = request.count - accepted.length;
    const recentForPrompt = [...previousQuestions, ...accepted.map((q) => q.question)].slice(
      -MAX_PREVIOUS_QUESTIONS_CONTEXT,
    );

    const messages = buildQuizPrompt(nodesContextJson, {
      count: remaining,
      types: request.types,
      difficulty: request.difficulty,
      previousQuestions: recentForPrompt,
      retryFeedback: attempt > 0 ? retryFeedback : undefined,
    });

    let rawResponse: { questions: unknown[] } | null = null;
    try {
      const llmResult = await llm.generateStructured({
        task: 'quiz',
        messages,
        schema: z.object({ questions: z.array(z.unknown()) }),
        schemaName: 'ai_quiz',
        jsonSchema: getAiQuizJsonSchema() as Record<string, unknown>,
        temperature: QUIZ_TEMPERATURE,
      });
      rawResponse = llmResult.data;
      totalTokensIn += llmResult.tokens_in;
      totalTokensOut += llmResult.tokens_out;
    } catch {
      if (attempt >= MAX_ITEM_RETRIES) {
        break;
      }
      retryFeedback = ['Keluaran sebelumnya bukan JSON array questions yang valid.'];
      continue;
    }

    const items = Array.isArray(rawResponse?.questions) ? rawResponse.questions : [];
    const roundErrors: string[] = [];

    for (const item of items) {
      if (accepted.length >= request.count) {
        break;
      }
      const validation = validateQuizQuestionItem(item, {
        validNodeIds,
        allowedTypes,
        seenQuestions,
      });

      if (validation.success) {
        seenQuestions.add(normalizeQuestionText(validation.data.question));
        accepted.push(validation.data);
      } else {
        roundErrors.push(...validation.errors);
      }
    }

    if (accepted.length < request.count) {
      retryFeedback =
        roundErrors.length > 0
          ? roundErrors.slice(0, 5)
          : [`Jumlah soal valid masih kurang (${accepted.length}/${request.count}).`];
    }
  }

  if (totalTokensIn > 0 || totalTokensOut > 0) {
    await logUsage(userId, db, {
      id: randomUUID(),
      action: 'quiz',
      tokens_in: totalTokensIn,
      tokens_out: totalTokensOut,
    }).catch(() => {});
  }

  if (accepted.length === 0) {
    throw new QuizGenerationError(
      'AI gagal menghasilkan soal kuis yang valid. Silakan coba lagi.',
      502,
    );
  }

  const savedPublicQuestions: PublicQuizQuestion[] = [];

  for (const item of accepted) {
    const shuffledOptions =
      item.type === 'mcq' ? shuffleOptionsWithKey(item.options) : ['true', 'false'];

    const row = await createQuestion(userId, db, {
      id: randomUUID(),
      session_id: sessionId,
      node_id: item.node_id,
      type: item.type,
      question: item.question,
      options: shuffledOptions,
      answer_key: item.answer_key,
      explanation: item.explanation,
      difficulty: item.difficulty,
    });

    if (row) {
      savedPublicQuestions.push({
        id: row.id,
        node_id: row.node_id,
        type: row.type as QuestionType,
        question: row.question,
        options: row.options,
        difficulty: row.difficulty as PublicQuizQuestion['difficulty'],
      });
    }
  }

  const quizId = randomUUID();
  await createQuiz(userId, db, {
    id: quizId,
    session_id: sessionId,
    question_ids: savedPublicQuestions.map((q) => q.id),
    requested_count: request.count,
  });

  return {
    quiz_id: quizId,
    requested_count: request.count,
    generated_count: savedPublicQuestions.length,
    questions: savedPublicQuestions,
  };
}
