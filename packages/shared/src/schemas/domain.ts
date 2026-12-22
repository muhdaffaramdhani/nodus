import { z } from 'zod';

export const userIdSchema = z.string().trim().min(1);

export const documentStatusSchema = z.enum(['uploaded', 'processing', 'ready', 'failed']);
export type DocumentStatus = z.infer<typeof documentStatusSchema>;

export const documentFileTypeSchema = z.enum(['pdf', 'docx', 'pptx', 'txt', 'image']);
export type DocumentFileType = z.infer<typeof documentFileTypeSchema>;

export const questionTypeSchema = z.enum(['mcq', 'tf']);
export type QuestionType = z.infer<typeof questionTypeSchema>;

export const questionDifficultySchema = z.enum(['easy', 'medium', 'hard']);
export type QuestionDifficulty = z.infer<typeof questionDifficultySchema>;

export const mergeDraftStatusSchema = z.enum(['pending', 'applied', 'rejected']);
export type MergeDraftStatus = z.infer<typeof mergeDraftStatusSchema>;

export const sessionSchema = z.object({
  id: z.string().trim().min(1),
  user_id: userIdSchema,
  title: z.string().trim().min(1).max(120),
  created_at: z.iso.datetime(),
});
export type Session = z.infer<typeof sessionSchema>;

export const documentSchema = z.object({
  id: z.string().trim().min(1),
  user_id: userIdSchema,
  session_id: z.string().trim().min(1),
  file_name: z.string().trim().min(1),
  file_type: documentFileTypeSchema,
  order_no: z.number().int().min(1),
  page_count: z.number().int().min(1).nullable(),
  status: documentStatusSchema,
  error_message: z.string().nullable(),
  storage_path: z.string().trim().min(1),
  completed_chunks: z.number().int().min(0).default(0),
  total_chunks: z.number().int().min(0).default(0),
  created_at: z.iso.datetime(),
});
export type Document = z.infer<typeof documentSchema>;

export const processDocumentStepRequestSchema = z.object({
  expected_chunk: z.number().int().min(0).optional(),
});
export type ProcessDocumentStepRequest = z.infer<typeof processDocumentStepRequestSchema>;

export const nodeSchema = z
  .object({
    id: z.string().trim().min(1),
    user_id: userIdSchema,
    session_id: z.string().trim().min(1),
    parent_id: z.string().trim().min(1).nullable(),
    label: z.string().trim().min(1).max(60),
    detail: z.string().trim().max(400),
    level: z.number().int().min(0),
    source_doc_id: z.string().trim().min(1).nullable(),
    source_page: z.number().int().min(1).nullable(),
    edited_by_user: z.boolean(),
    pos_x: z.number(),
    pos_y: z.number(),
  })
  .refine((n) => (n.source_doc_id === null) === (n.source_page === null), {
    message: 'source_doc_id dan source_page harus sama-sama ada atau sama-sama kosong',
  });
export type Node = z.infer<typeof nodeSchema>;

export const linkSchema = z.object({
  id: z.string().trim().min(1),
  user_id: userIdSchema,
  session_id: z.string().trim().min(1),
  from_node: z.string().trim().min(1),
  to_node: z.string().trim().min(1),
  label: z.string().trim().min(1).max(60),
});
export type Link = z.infer<typeof linkSchema>;

export const questionSchema = z.object({
  id: z.string().trim().min(1),
  user_id: userIdSchema,
  session_id: z.string().trim().min(1),
  node_id: z.string().trim().min(1),
  type: questionTypeSchema,
  question: z.string().trim().min(1),
  options: z.array(z.string().trim().min(1)).nullable(),
  answer_key: z.string().trim().min(1),
  explanation: z.string().trim().min(1),
  difficulty: questionDifficultySchema,
});
export type Question = z.infer<typeof questionSchema>;

export const attemptAnswerSchema = z.object({
  question_id: z.string().trim().min(1),
  node_id: z.string().trim().min(1),
  selected_answer: z.string().trim().min(1),
  is_correct: z.boolean(),
});
export type AttemptAnswer = z.infer<typeof attemptAnswerSchema>;

export const attemptSchema = z.object({
  id: z.string().trim().min(1),
  user_id: userIdSchema,
  session_id: z.string().trim().min(1),
  score: z.number().min(0).max(100),
  answers: z.array(attemptAnswerSchema),
  created_at: z.iso.datetime(),
});
export type Attempt = z.infer<typeof attemptSchema>;

export const splitDocumentToSessionRequestSchema = z.object({
  title: z.string().trim().min(1, 'Judul sesi wajib diisi').max(200, 'Judul sesi terlalu panjang'),
});
export type SplitDocumentToSessionRequest = z.infer<typeof splitDocumentToSessionRequestSchema>;

export const splitDocumentToSessionResponseSchema = z.object({
  session: sessionSchema,
  document_id: z.string().trim().min(1),
});
export type SplitDocumentToSessionResponse = z.infer<typeof splitDocumentToSessionResponseSchema>;
