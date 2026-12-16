import { z } from 'zod';
import { questionDifficultySchema, questionTypeSchema } from './domain.js';
import type { ValidationResult } from './ai-merge.js';

export const mcqQuestionSchema = z
  .object({
    node_id: z.string().trim().min(1),
    type: z.literal('mcq'),
    question: z.string().trim().min(1),
    options: z.array(z.string().trim().min(1)).length(4, 'MCQ harus memiliki tepat 4 opsi'),
    answer_key: z.string().trim().min(1),
    explanation: z.string().trim().min(1),
    difficulty: questionDifficultySchema,
  })
  .refine((q) => q.options.includes(q.answer_key), {
    message: 'answer_key MCQ harus cocok dengan salah satu opsi',
    path: ['answer_key'],
  });

export const tfQuestionSchema = z.object({
  node_id: z.string().trim().min(1),
  type: z.literal('tf'),
  question: z.string().trim().min(1),
  options: z.tuple([z.literal('true'), z.literal('false')]).optional(),
  answer_key: z.enum(['true', 'false']),
  explanation: z.string().trim().min(1),
  difficulty: questionDifficultySchema,
});

export const aiQuizQuestionSchema = z.discriminatedUnion('type', [
  mcqQuestionSchema,
  tfQuestionSchema,
]);
export type AiQuizQuestion = z.infer<typeof aiQuizQuestionSchema>;

export const aiQuizOutputSchema = z.object({
  questions: z.array(aiQuizQuestionSchema).min(1, 'Minimal 1 soal'),
});
export type AiQuizOutput = z.infer<typeof aiQuizOutputSchema>;

export interface QuizValidationOptions {
  validNodeIds: ReadonlySet<string>;
  expectedCount?: number;
}

export function validateQuizOutput(
  input: unknown,
  options: QuizValidationOptions,
): ValidationResult<AiQuizOutput> {
  const parsed = aiQuizOutputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    };
  }

  const errors: string[] = [];

  if (
    options.expectedCount !== undefined &&
    parsed.data.questions.length !== options.expectedCount
  ) {
    errors.push(
      `Jumlah soal harus ${options.expectedCount}, diterima ${parsed.data.questions.length}`,
    );
  }

  parsed.data.questions.forEach((q, index) => {
    if (!options.validNodeIds.has(q.node_id)) {
      errors.push(`questions[${index}].node_id tidak ditemukan di sesi: ${q.node_id}`);
    }
  });

  if (errors.length > 0) {
    return { success: false, errors };
  }

  return { success: true, data: parsed.data };
}

export const quizScopeSchema = z.enum(['all', 'subtree']);
export type QuizScope = z.infer<typeof quizScopeSchema>;

export const quizDifficultyFilterSchema = z.enum(['easy', 'medium', 'hard', 'mixed']);
export type QuizDifficultyFilter = z.infer<typeof quizDifficultyFilterSchema>;

export const generateQuizRequestSchema = z
  .object({
    scope: quizScopeSchema.default('all'),
    root_node_id: z.string().trim().min(1).optional(),
    count: z.number().int().min(1).max(20).default(5),
    types: z.array(questionTypeSchema).min(1).default(['mcq', 'tf']),
    difficulty: quizDifficultyFilterSchema.default('mixed'),
    focus_weak_nodes: z.boolean().default(false),
  })
  .refine((val) => val.scope !== 'subtree' || Boolean(val.root_node_id), {
    message: 'root_node_id wajib diisi untuk scope subtree',
    path: ['root_node_id'],
  });
export type GenerateQuizRequest = z.infer<typeof generateQuizRequestSchema>;

export const publicQuizQuestionSchema = z.object({
  id: z.string().trim().min(1),
  node_id: z.string().trim().min(1),
  type: questionTypeSchema,
  question: z.string().trim().min(1),
  options: z.array(z.string().trim().min(1)).nullable(),
  difficulty: questionDifficultySchema,
});
export type PublicQuizQuestion = z.infer<typeof publicQuizQuestionSchema>;

export const attemptItemStatusSchema = z.enum(['correct', 'wrong', 'unanswered']);
export type AttemptItemStatus = z.infer<typeof attemptItemStatusSchema>;

export const submitAttemptResponseSchema = z.object({
  attempt_id: z.string().trim().min(1),
  quiz_id: z.string().trim().min(1),
  session_id: z.string().trim().min(1),
  score: z.number().min(0).max(100),
  answered_count: z.number().int().min(0),
  correct_count: z.number().int().min(0),
  total_count: z.number().int().min(1),
  wrong_node_ids: z.array(z.string().trim().min(1)),
});
export type SubmitAttemptResponse = z.infer<typeof submitAttemptResponseSchema>;

export const attemptResultDetailItemSchema = z.object({
  question_id: z.string().trim().min(1),
  node_id: z.string().trim().min(1),
  type: questionTypeSchema,
  question: z.string().trim().min(1),
  options: z.array(z.string().trim().min(1)).nullable(),
  status: attemptItemStatusSchema,
  selected_answer: z.string().nullable(),
  correct_answer: z.string().trim().min(1),
  explanation: z.string().trim().min(1),
});
export type AttemptResultDetailItem = z.infer<typeof attemptResultDetailItemSchema>;

export const attemptResultResponseSchema = z.object({
  attempt_id: z.string().trim().min(1),
  quiz_id: z.string().trim().min(1).nullable(),
  session_id: z.string().trim().min(1),
  score: z.number().min(0).max(100),
  answered_count: z.number().int().min(0),
  correct_count: z.number().int().min(0),
  total_count: z.number().int().min(0),
  wrong_node_ids: z.array(z.string().trim().min(1)),
  created_at: z.string(),
  items: z.array(attemptResultDetailItemSchema),
});
export type AttemptResultResponse = z.infer<typeof attemptResultResponseSchema>;

export const retryWrongResponseSchema = z.object({
  quiz_id: z.string().trim().min(1),
  requested_count: z.number().int().min(1),
  generated_count: z.number().int().min(1),
  questions: z.array(publicQuizQuestionSchema),
});
export type RetryWrongResponse = z.infer<typeof retryWrongResponseSchema>;

export const SESSION_ATTEMPTS_LIMIT = 20;

export const sessionAttemptSummarySchema = z.object({
  attempt_id: z.string().trim().min(1),
  quiz_id: z.string().trim().min(1).nullable(),
  score: z.number().min(0).max(100),
  answered_count: z.number().int().min(0),
  correct_count: z.number().int().min(0),
  total_count: z.number().int().min(0),
  created_at: z.string(),
});
export type SessionAttemptSummary = z.infer<typeof sessionAttemptSummarySchema>;

export const sessionAttemptsResponseSchema = z.object({
  attempts: z.array(sessionAttemptSummarySchema),
  total_attempts: z.number().int().min(0),
});
export type SessionAttemptsResponse = z.infer<typeof sessionAttemptsResponseSchema>;

export function normalizeQuestionText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface QuizItemValidationOptions {
  validNodeIds: ReadonlySet<string>;
  allowedTypes?: ReadonlySet<'mcq' | 'tf'>;
  seenQuestions?: ReadonlySet<string>;
}

export function validateQuizQuestionItem(
  input: unknown,
  options: QuizItemValidationOptions,
): ValidationResult<AiQuizQuestion> {
  const parsed = aiQuizQuestionSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false,
      errors: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`),
    };
  }

  const errors: string[] = [];
  const q = parsed.data;

  if (!options.validNodeIds.has(q.node_id)) {
    errors.push(`node_id tidak valid untuk scope sesi ini: ${q.node_id}`);
  }

  if (options.allowedTypes && !options.allowedTypes.has(q.type)) {
    errors.push(`tipe soal ${q.type} tidak termasuk dalam tipe yang diminta`);
  }

  if (options.seenQuestions && options.seenQuestions.has(normalizeQuestionText(q.question))) {
    errors.push('pertanyaan duplikat dengan soal sebelumnya');
  }

  if (errors.length > 0) {
    return { success: false, errors };
  }

  return { success: true, data: q };
}

export function getAiQuizJsonSchema() {
  return z.toJSONSchema(aiQuizOutputSchema);
}
