import { z } from 'zod';
import { questionDifficultySchema } from './domain.js';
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

export function getAiQuizJsonSchema() {
  return z.toJSONSchema(aiQuizOutputSchema);
}
