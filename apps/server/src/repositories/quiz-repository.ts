import type { AttemptAnswer } from '@nodus/shared';
import { and, count, desc, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { attempts, questions, quizzes, sessions } from '../db/schema.js';
import { isSessionOwnedByUser } from './ownership.js';

export type QuestionRow = typeof questions.$inferSelect;
export type AttemptRow = typeof attempts.$inferSelect;
export type QuizRow = typeof quizzes.$inferSelect;

export interface CreateQuestionInput {
  id: string;
  session_id: string;
  node_id: string;
  type: string;
  question: string;
  options: string[] | null;
  answer_key: string;
  explanation: string;
  difficulty: string;
}

export interface CreateAttemptInput {
  id: string;
  session_id: string;
  score: number;
  answers: AttemptAnswer[];
}

export async function createQuestion(
  userId: string,
  db: AppDatabase,
  input: CreateQuestionInput,
): Promise<QuestionRow | null> {
  if (!(await isSessionOwnedByUser(userId, db, input.session_id))) {
    return null;
  }

  const rows = await db
    .insert(questions)
    .values({
      id: input.id,
      user_id: userId,
      session_id: input.session_id,
      node_id: input.node_id,
      type: input.type,
      question: input.question,
      options: input.options,
      answer_key: input.answer_key,
      explanation: input.explanation,
      difficulty: input.difficulty,
    })
    .returning();
  return rows[0] ?? null;
}

export async function listQuestionsBySession(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<QuestionRow[]> {
  const rows = await db
    .select({ q: questions })
    .from(questions)
    .innerJoin(sessions, eq(questions.session_id, sessions.id))
    .where(
      and(
        eq(questions.session_id, sessionId),
        eq(sessions.user_id, userId),
        eq(questions.user_id, userId),
      ),
    );
  return rows.map((r) => r.q);
}

export async function getQuestionById(
  userId: string,
  db: AppDatabase,
  questionId: string,
): Promise<QuestionRow | null> {
  const rows = await db
    .select({ q: questions })
    .from(questions)
    .innerJoin(sessions, eq(questions.session_id, sessions.id))
    .where(
      and(
        eq(questions.id, questionId),
        eq(sessions.user_id, userId),
        eq(questions.user_id, userId),
      ),
    )
    .limit(1);
  return rows[0]?.q ?? null;
}

export async function updateQuestionText(
  userId: string,
  db: AppDatabase,
  questionId: string,
  questionText: string,
): Promise<QuestionRow | null> {
  const existing = await getQuestionById(userId, db, questionId);
  if (!existing) {
    return null;
  }

  const rows = await db
    .update(questions)
    .set({ question: questionText })
    .where(and(eq(questions.id, questionId), eq(questions.user_id, userId)))
    .returning();
  return rows[0] ?? null;
}

export async function deleteQuestion(
  userId: string,
  db: AppDatabase,
  questionId: string,
): Promise<boolean> {
  const existing = await getQuestionById(userId, db, questionId);
  if (!existing) {
    return false;
  }

  const rows = await db
    .delete(questions)
    .where(and(eq(questions.id, questionId), eq(questions.user_id, userId)))
    .returning();
  return rows.length > 0;
}

export async function createAttempt(
  userId: string,
  db: AppDatabase,
  input: CreateAttemptInput,
): Promise<AttemptRow | null> {
  if (!(await isSessionOwnedByUser(userId, db, input.session_id))) {
    return null;
  }

  const rows = await db
    .insert(attempts)
    .values({
      id: input.id,
      user_id: userId,
      session_id: input.session_id,
      score: input.score,
      answers: input.answers,
    })
    .returning();
  return rows[0] ?? null;
}

export async function listAttemptsBySession(
  userId: string,
  db: AppDatabase,
  sessionId: string,
): Promise<AttemptRow[]> {
  const rows = await db
    .select({ attempt: attempts })
    .from(attempts)
    .innerJoin(sessions, eq(attempts.session_id, sessions.id))
    .where(
      and(
        eq(attempts.session_id, sessionId),
        eq(sessions.user_id, userId),
        eq(attempts.user_id, userId),
      ),
    )
    .orderBy(desc(attempts.created_at));
  return rows.map((r) => r.attempt);
}

export interface SessionAttemptWithQuiz {
  attempt: AttemptRow;
  questionIds: string[] | null;
}

export async function listSessionAttemptsWithQuiz(
  userId: string,
  db: AppDatabase,
  sessionId: string,
  limit: number,
): Promise<{ rows: SessionAttemptWithQuiz[]; totalAttempts: number }> {
  const whereClause = and(
    eq(attempts.session_id, sessionId),
    eq(sessions.user_id, userId),
    eq(attempts.user_id, userId),
  );

  const [countResult, rows] = await Promise.all([
    db
      .select({ total: count() })
      .from(attempts)
      .innerJoin(sessions, eq(attempts.session_id, sessions.id))
      .where(whereClause),
    db
      .select({
        attempt: attempts,
        questionIds: quizzes.question_ids,
      })
      .from(attempts)
      .innerJoin(sessions, eq(attempts.session_id, sessions.id))
      .leftJoin(quizzes, and(eq(attempts.quiz_id, quizzes.id), eq(quizzes.user_id, userId)))
      .where(whereClause)
      .orderBy(desc(attempts.created_at), desc(attempts.id))
      .limit(limit),
  ]);

  return {
    rows: rows.map((r) => ({
      attempt: r.attempt,
      questionIds: r.questionIds ?? null,
    })),
    totalAttempts: Number(countResult[0]?.total ?? 0),
  };
}

export async function getAttemptById(
  userId: string,
  db: AppDatabase,
  attemptId: string,
): Promise<AttemptRow | null> {
  const rows = await db
    .select({ attempt: attempts })
    .from(attempts)
    .innerJoin(sessions, eq(attempts.session_id, sessions.id))
    .where(
      and(eq(attempts.id, attemptId), eq(sessions.user_id, userId), eq(attempts.user_id, userId)),
    )
    .limit(1);
  return rows[0]?.attempt ?? null;
}

export async function deleteAttempt(
  userId: string,
  db: AppDatabase,
  attemptId: string,
): Promise<boolean> {
  const existing = await getAttemptById(userId, db, attemptId);
  if (!existing) {
    return false;
  }

  const rows = await db
    .delete(attempts)
    .where(and(eq(attempts.id, attemptId), eq(attempts.user_id, userId)))
    .returning();
  return rows.length > 0;
}

export async function createQuiz(
  userId: string,
  db: AppDatabase,
  input: {
    id: string;
    session_id: string;
    question_ids: string[];
    requested_count: number;
  },
): Promise<QuizRow | null> {
  if (!(await isSessionOwnedByUser(userId, db, input.session_id))) {
    return null;
  }

  const rows = await db
    .insert(quizzes)
    .values({
      id: input.id,
      user_id: userId,
      session_id: input.session_id,
      question_ids: input.question_ids,
      requested_count: input.requested_count,
      answers: [],
    })
    .returning();
  return rows[0] ?? null;
}

export async function getQuizById(
  userId: string,
  db: AppDatabase,
  quizId: string,
): Promise<QuizRow | null> {
  const rows = await db
    .select({ quiz: quizzes })
    .from(quizzes)
    .innerJoin(sessions, eq(quizzes.session_id, sessions.id))
    .where(and(eq(quizzes.id, quizId), eq(sessions.user_id, userId), eq(quizzes.user_id, userId)))
    .limit(1);
  return rows[0]?.quiz ?? null;
}

export async function updateQuizAnswers(
  userId: string,
  db: AppDatabase,
  quizId: string,
  answers: AttemptAnswer[],
): Promise<QuizRow | null> {
  const existing = await getQuizById(userId, db, quizId);
  if (!existing) {
    return null;
  }

  const rows = await db
    .update(quizzes)
    .set({ answers })
    .where(and(eq(quizzes.id, quizId), eq(quizzes.user_id, userId)))
    .returning();
  return rows[0] ?? null;
}

export async function submitQuizAttemptIdempotent(
  userId: string,
  db: AppDatabase,
  input: {
    id: string;
    quizId: string;
    sessionId: string;
    score: number;
    answers: AttemptAnswer[];
  },
): Promise<{ attempt: AttemptRow; created: boolean } | null> {
  if (!(await isSessionOwnedByUser(userId, db, input.sessionId))) {
    return null;
  }

  const inserted = await db
    .insert(attempts)
    .values({
      id: input.id,
      user_id: userId,
      session_id: input.sessionId,
      quiz_id: input.quizId,
      score: input.score,
      answers: input.answers,
    })
    .onConflictDoNothing({
      target: [attempts.quiz_id, attempts.user_id],
    })
    .returning();

  let attempt = inserted[0];
  const created = Boolean(attempt);

  if (!attempt) {
    const existing = await db
      .select()
      .from(attempts)
      .where(and(eq(attempts.quiz_id, input.quizId), eq(attempts.user_id, userId)))
      .limit(1);
    attempt = existing[0];
  }

  if (!attempt) {
    return null;
  }

  await db
    .update(quizzes)
    .set({ submitted_attempt_id: attempt.id })
    .where(and(eq(quizzes.id, input.quizId), eq(quizzes.user_id, userId)));

  return { attempt, created };
}

export async function createRetryQuizIdempotent(
  userId: string,
  db: AppDatabase,
  input: {
    quizId: string;
    sessionId: string;
    sourceAttemptId: string;
    questionsToCopy: CreateQuestionInput[];
  },
): Promise<{ quiz: QuizRow; created: boolean } | null> {
  if (!(await isSessionOwnedByUser(userId, db, input.sessionId))) {
    return null;
  }

  const questionIds = input.questionsToCopy.map((q) => q.id);

  const inserted = await db
    .insert(quizzes)
    .values({
      id: input.quizId,
      user_id: userId,
      session_id: input.sessionId,
      source_attempt_id: input.sourceAttemptId,
      question_ids: questionIds,
      requested_count: questionIds.length,
      answers: [],
    })
    .onConflictDoNothing({
      target: [quizzes.source_attempt_id, quizzes.user_id],
    })
    .returning();

  const createdQuiz = inserted[0];
  if (createdQuiz) {
    for (const q of input.questionsToCopy) {
      await db.insert(questions).values({
        id: q.id,
        user_id: userId,
        session_id: q.session_id,
        node_id: q.node_id,
        type: q.type,
        question: q.question,
        options: q.options,
        answer_key: q.answer_key,
        explanation: q.explanation,
        difficulty: q.difficulty,
      });
    }
    return { quiz: createdQuiz, created: true };
  }

  const existing = await db
    .select()
    .from(quizzes)
    .where(and(eq(quizzes.source_attempt_id, input.sourceAttemptId), eq(quizzes.user_id, userId)))
    .limit(1);

  if (!existing[0]) {
    return null;
  }

  return { quiz: existing[0], created: false };
}
