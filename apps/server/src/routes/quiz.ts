import { randomUUID } from 'node:crypto';
import {
  generateQuizRequestSchema,
  SESSION_ATTEMPTS_LIMIT,
  sessionAttemptsResponseSchema,
  type AttemptResultDetailItem,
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
  createRetryQuizIdempotent,
  getAttemptById,
  getQuestionById,
  getQuizById,
  isSessionOwnedByUser,
  listQuestionsBySession,
  listSessionAttemptsWithQuiz,
  submitQuizAttemptIdempotent,
  updateQuizAnswers,
} from '../repositories/index.js';
import { generateQuizForSession, QuizGenerationError } from '../services/generate-quiz.js';
import {
  collectWrongQuestionIds,
  scoreQuizAttempt,
  shuffleOptions,
} from '../services/quiz-scoring.js';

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

    const { userId, email } = c.get('auth');
    const quotaResult = await quota.checkAndConsume(userId, 'quiz', email);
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
    if (quiz.submitted_attempt_id) {
      return c.json({ error: 'Kuis ini sudah dikirim; jawaban tidak dapat diubah lagi.' }, 409);
    }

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

  router.post('/quizzes/:quizId/submit-attempt', async (c) => {
    const { userId } = c.get('auth');
    const quiz = await getQuizById(userId, db.db, c.req.param('quizId'));
    if (!quiz) {
      return c.json({ error: 'Kuis tidak ditemukan' }, 404);
    }

    if (quiz.submitted_attempt_id) {
      const existingAttempt = await getAttemptById(userId, db.db, quiz.submitted_attempt_id);
      if (existingAttempt) {
        const summary = scoreQuizAttempt(quiz.question_ids, existingAttempt.answers);
        return c.json(
          {
            attempt_id: existingAttempt.id,
            quiz_id: quiz.id,
            session_id: quiz.session_id,
            ...summary,
          },
          200,
        );
      }
    }

    if (quiz.answers.length === 0) {
      return c.json({ error: 'Minimal 1 soal harus dijawab sebelum mengirim kuis.' }, 400);
    }

    const summary = scoreQuizAttempt(quiz.question_ids, quiz.answers);
    const saved = await submitQuizAttemptIdempotent(userId, db.db, {
      id: randomUUID(),
      quizId: quiz.id,
      sessionId: quiz.session_id,
      score: summary.score,
      answers: quiz.answers,
    });

    if (!saved) {
      return c.json({ error: 'Gagal menyimpan hasil kuis.' }, 500);
    }

    const finalSummary = saved.created
      ? summary
      : scoreQuizAttempt(quiz.question_ids, saved.attempt.answers);

    return c.json(
      {
        attempt_id: saved.attempt.id,
        quiz_id: quiz.id,
        session_id: quiz.session_id,
        ...finalSummary,
      },
      saved.created ? 201 : 200,
    );
  });

  router.get('/sessions/:sessionId/attempts', async (c) => {
    const { userId } = c.get('auth');
    const sessionId = c.req.param('sessionId');
    const owned = await isSessionOwnedByUser(userId, db.db, sessionId);
    if (!owned) {
      return c.json({ error: 'Sesi tidak ditemukan' }, 404);
    }

    const { rows, totalAttempts } = await listSessionAttemptsWithQuiz(
      userId,
      db.db,
      sessionId,
      SESSION_ATTEMPTS_LIMIT,
    );

    const items = rows.map(({ attempt, questionIds }) => {
      const resolvedIds = questionIds ?? attempt.answers.map((a) => a.question_id);
      const summary = scoreQuizAttempt(resolvedIds, attempt.answers);
      return {
        attempt_id: attempt.id,
        quiz_id: attempt.quiz_id ?? null,
        score: attempt.score,
        answered_count: summary.answered_count,
        correct_count: summary.correct_count,
        total_count: summary.total_count,
        created_at: attempt.created_at.toISOString(),
      };
    });

    const payload = sessionAttemptsResponseSchema.parse({
      attempts: items,
      total_attempts: totalAttempts,
    });
    return c.json(payload);
  });

  router.get('/attempts/:attemptId', async (c) => {
    const { userId } = c.get('auth');
    const attempt = await getAttemptById(userId, db.db, c.req.param('attemptId'));
    if (!attempt) {
      return c.json({ error: 'Hasil kuis tidak ditemukan' }, 404);
    }

    const quiz = attempt.quiz_id ? await getQuizById(userId, db.db, attempt.quiz_id) : null;
    const sessionQuestions = await listQuestionsBySession(userId, db.db, attempt.session_id);
    const questionById = new Map(sessionQuestions.map((q) => [q.id, q]));

    const questionIds = quiz?.question_ids ?? attempt.answers.map((a) => a.question_id);
    const answerByQuestionId = new Map(attempt.answers.map((a) => [a.question_id, a]));
    const summary = scoreQuizAttempt(questionIds, attempt.answers);

    const items: AttemptResultDetailItem[] = [];
    for (const qId of questionIds) {
      const q = questionById.get(qId);
      if (!q) {
        continue;
      }
      const ans = answerByQuestionId.get(qId);
      items.push({
        question_id: q.id,
        node_id: q.node_id,
        type: q.type as QuestionType,
        question: q.question,
        options: q.options,
        status: !ans ? 'unanswered' : ans.is_correct ? 'correct' : 'wrong',
        selected_answer: ans?.selected_answer ?? null,
        correct_answer: q.answer_key,
        explanation: q.explanation,
      });
    }

    return c.json({
      attempt_id: attempt.id,
      quiz_id: attempt.quiz_id ?? null,
      session_id: attempt.session_id,
      score: attempt.score,
      answered_count: summary.answered_count,
      correct_count: summary.correct_count,
      total_count: summary.total_count,
      wrong_node_ids: summary.wrong_node_ids,
      created_at: attempt.created_at.toISOString(),
      items,
    });
  });

  router.post('/attempts/:attemptId/retry-wrong', async (c) => {
    const { userId } = c.get('auth');
    const attempt = await getAttemptById(userId, db.db, c.req.param('attemptId'));
    if (!attempt) {
      return c.json({ error: 'Hasil kuis tidak ditemukan' }, 404);
    }

    const wrongQuestionIds = collectWrongQuestionIds(attempt.answers);
    if (wrongQuestionIds.length === 0) {
      return c.json({ error: 'Tidak ada soal yang salah pada percobaan ini.' }, 400);
    }

    const sessionQuestions = await listQuestionsBySession(userId, db.db, attempt.session_id);
    const byId = new Map(sessionQuestions.map((q) => [q.id, q]));

    const questionsToCopy = wrongQuestionIds
      .map((qId) => byId.get(qId))
      .filter((row): row is NonNullable<typeof row> => row !== undefined)
      .map((row) => ({
        id: randomUUID(),
        session_id: attempt.session_id,
        node_id: row.node_id,
        type: row.type,
        question: row.question,
        options:
          row.type === 'mcq' && Array.isArray(row.options)
            ? shuffleOptions(row.options)
            : row.options,
        answer_key: row.answer_key,
        explanation: row.explanation,
        difficulty: row.difficulty,
      }));

    if (questionsToCopy.length === 0) {
      return c.json({ error: 'Soal yang salah tidak lagi tersedia di sesi ini.' }, 400);
    }

    const saved = await createRetryQuizIdempotent(userId, db.db, {
      quizId: randomUUID(),
      sessionId: attempt.session_id,
      sourceAttemptId: attempt.id,
      questionsToCopy,
    });

    if (!saved) {
      return c.json({ error: 'Gagal membuat kuis ulang.' }, 500);
    }

    const currentQuestions = saved.created
      ? questionsToCopy
      : (await listQuestionsBySession(userId, db.db, attempt.session_id)).filter((q) =>
          saved.quiz.question_ids.includes(q.id),
        );

    const publicQuestions: PublicQuizQuestion[] = currentQuestions.map((q) => ({
      id: q.id,
      node_id: q.node_id,
      type: q.type as QuestionType,
      question: q.question,
      options: q.options,
      difficulty: q.difficulty as QuestionDifficulty,
    }));

    return c.json(
      {
        quiz_id: saved.quiz.id,
        requested_count: publicQuestions.length,
        generated_count: publicQuestions.length,
        questions: publicQuestions,
      },
      saved.created ? 201 : 200,
    );
  });

  return router;
}
