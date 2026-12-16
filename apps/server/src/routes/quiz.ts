import {
  generateQuizRequestSchema,
  type PublicQuizQuestion,
  type QuestionDifficulty,
  type QuestionType,
} from '@nodus/shared';
import { Hono } from 'hono';
import { z } from 'zod';
import type { QuotaPolicy } from '../adapters/types.js';
import type { DatabaseContext } from '../db/index.js';
import type { LlmService } from '../llm/client.js';
import type { AppVariables } from '../middleware/auth.js';
import {
  getQuestionById,
  getQuizById,
  listQuestionsBySession,
  updateQuizAnswers,
} from '../repositories/index.js';
import { generateQuizForSession, QuizGenerationError } from '../services/generate-quiz.js';

const checkAnswerBodySchema = z.object({
  question_id: z.string().trim().min(1, 'question_id wajib diisi'),
  selected_answer: z.string().trim().min(1, 'Jawaban wajib dipilih'),
});

export interface QuizRouterDeps {
  db: DatabaseContext;
  llm: LlmService;
  quota: QuotaPolicy;
}

export function createQuizRouter({ db, llm, quota }: QuizRouterDeps) {
  const router = new Hono<{ Variables: AppVariables }>();

  router.post('/sessions/:sessionId/generate-quiz', async (c) => {
    const raw: unknown = await c.req.json().catch(() => ({}));
    const parsed = generateQuizRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'Parameter kuis tidak valid' },
        400,
      );
    }

    const { userId } = c.get('auth');
    const quotaResult = await quota.checkAndConsume(userId, 'quiz');
    if (!quotaResult.allowed) {
      return c.json({ error: quotaResult.reason ?? 'Kuota harian pembuatan kuis habis' }, 429);
    }

    try {
      const result = await generateQuizForSession({
        userId,
        sessionId: c.req.param('sessionId'),
        db: db.db,
        llm,
        request: parsed.data,
      });
      return c.json(result, 201);
    } catch (err) {
      if (err instanceof QuizGenerationError) {
        return c.json({ error: err.message }, err.statusCode);
      }
      throw err;
    }
  });

  router.get('/quizzes/:quizId', async (c) => {
    const { userId } = c.get('auth');
    const quiz = await getQuizById(userId, db.db, c.req.param('quizId'));
    if (!quiz) {
      return c.json({ error: 'Kuis tidak ditemukan' }, 404);
    }

    const sessionQuestions = await listQuestionsBySession(userId, db.db, quiz.session_id);
    const byId = new Map(sessionQuestions.map((q) => [q.id, q]));

    const questions: PublicQuizQuestion[] = [];
    for (const qId of quiz.question_ids) {
      const row = byId.get(qId);
      if (row) {
        questions.push({
          id: row.id,
          node_id: row.node_id,
          type: row.type as QuestionType,
          question: row.question,
          options: row.options,
          difficulty: row.difficulty as QuestionDifficulty,
        });
      }
    }

    // Hanya kembalikan kunci & penjelasan untuk soal yang SUDAH diperiksa pada percobaan ini
    const checkedAnswers = quiz.answers
      .map((ans) => {
        const row = byId.get(ans.question_id);
        if (!row) {
          return null;
        }
        return {
          question_id: ans.question_id,
          selected_answer: ans.selected_answer,
          is_correct: ans.is_correct,
          correct_answer: row.answer_key,
          explanation: row.explanation,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);

    return c.json({
      quiz_id: quiz.id,
      session_id: quiz.session_id,
      requested_count: quiz.requested_count,
      generated_count: questions.length,
      questions,
      checked_answers: checkedAnswers,
    });
  });

  router.post('/quizzes/:quizId/check', async (c) => {
    const raw: unknown = await c.req.json().catch(() => null);
    const parsed = checkAnswerBodySchema.safeParse(raw);
    if (!parsed.success) {
      return c.json({ error: parsed.error.issues[0]?.message ?? 'Input jawaban tidak valid' }, 400);
    }

    const { userId } = c.get('auth');
    const quiz = await getQuizById(userId, db.db, c.req.param('quizId'));
    if (!quiz) {
      return c.json({ error: 'Kuis tidak ditemukan' }, 404);
    }

    const { question_id, selected_answer } = parsed.data;
    if (!quiz.question_ids.includes(question_id)) {
      return c.json({ error: 'Soal tidak ditemukan pada kuis ini' }, 404);
    }

    if (quiz.answers.some((ans) => ans.question_id === question_id)) {
      return c.json({ error: 'Soal ini sudah dijawab pada percobaan ini' }, 409);
    }

    const question = await getQuestionById(userId, db.db, question_id);
    if (!question) {
      return c.json({ error: 'Soal tidak ditemukan' }, 404);
    }

    const isCorrect = question.answer_key === selected_answer;
    await updateQuizAnswers(userId, db.db, quiz.id, [
      ...quiz.answers,
      {
        question_id,
        node_id: question.node_id,
        selected_answer,
        is_correct: isCorrect,
      },
    ]);

    return c.json({
      question_id,
      selected_answer,
      is_correct: isCorrect,
      correct_answer: question.answer_key,
      explanation: question.explanation,
    });
  });

  return router;
}
