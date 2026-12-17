import type { AttemptAnswer, DeletedSubtreeSnapshot, MergeOperation } from '@nodus/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const allowlist = pgTable('allowlist', {
  email: text('email').primaryKey(),
  role: text('role').notNull().default('user'),
  daily_upload_quota: integer('daily_upload_quota').notNull().default(10),
  daily_quiz_quota: integer('daily_quiz_quota').notNull().default(20),
  active: boolean('active').notNull().default(true),
});

export const usageLog = pgTable(
  'usage_log',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    action: text('action').notNull(),
    tokens_in: integer('tokens_in').notNull().default(0),
    tokens_out: integer('tokens_out').notNull().default(0),
    refunded_at: timestamp('refunded_at', { withTimezone: true }),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('usage_log_user_id_idx').on(table.user_id)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    title: text('title').notNull(),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('sessions_user_id_idx').on(table.user_id)],
);

export const documents = pgTable(
  'documents',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    file_name: text('file_name').notNull(),
    file_type: text('file_type').notNull(),
    order_no: integer('order_no').notNull(),
    page_count: integer('page_count'),
    status: text('status').notNull().default('uploaded'),
    error_message: text('error_message'),
    storage_path: text('storage_path').notNull(),
    completed_chunks: integer('completed_chunks').notNull().default(0),
    total_chunks: integer('total_chunks').notNull().default(0),
    processing_lock_until: timestamp('processing_lock_until', { withTimezone: true }),
    partial_state_json: jsonb('partial_state_json').$type<Record<string, unknown> | null>(),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('documents_user_id_idx').on(table.user_id),
    index('documents_session_id_idx').on(table.session_id),
    check(
      'documents_chunks_non_negative_check',
      sql`${table.completed_chunks} >= 0 AND ${table.total_chunks} >= 0`,
    ),
    check('documents_chunks_order_check', sql`${table.completed_chunks} <= ${table.total_chunks}`),
  ],
);

export const nodes = pgTable(
  'nodes',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    parent_id: text('parent_id'),
    label: text('label').notNull(),
    detail: text('detail').notNull(),
    level: integer('level').notNull().default(0),
    source_doc_id: text('source_doc_id'),
    source_page: integer('source_page'),
    edited_by_user: boolean('edited_by_user').notNull().default(false),
    pos_x: doublePrecision('pos_x').notNull().default(0),
    pos_y: doublePrecision('pos_y').notNull().default(0),
  },
  (table) => [
    index('nodes_user_id_idx').on(table.user_id),
    index('nodes_session_id_idx').on(table.session_id),
    check(
      'nodes_source_pair_chk',
      sql`(${table.source_doc_id} IS NULL) = (${table.source_page} IS NULL)`,
    ),
    check('nodes_source_page_chk', sql`${table.source_page} IS NULL OR ${table.source_page} >= 1`),
  ],
);

export const nodeSources = pgTable(
  'node_sources',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    node_id: text('node_id')
      .notNull()
      .references(() => nodes.id, { onDelete: 'cascade' }),
    document_id: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    page: integer('page').notNull(),
  },
  (table) => [
    index('node_sources_user_id_idx').on(table.user_id),
    index('node_sources_node_id_idx').on(table.node_id),
    index('node_sources_document_id_idx').on(table.document_id),
    uniqueIndex('node_sources_node_doc_uidx').on(table.node_id, table.document_id),
  ],
);

export const links = pgTable(
  'links',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    from_node: text('from_node')
      .notNull()
      .references(() => nodes.id, { onDelete: 'cascade' }),
    to_node: text('to_node')
      .notNull()
      .references(() => nodes.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
  },
  (table) => [
    index('links_user_id_idx').on(table.user_id),
    index('links_session_id_idx').on(table.session_id),
    uniqueIndex('links_session_from_to_uidx').on(table.session_id, table.from_node, table.to_node),
  ],
);

export const questions = pgTable(
  'questions',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    node_id: text('node_id')
      .notNull()
      .references(() => nodes.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    question: text('question').notNull(),
    options: jsonb('options').$type<string[] | null>(),
    answer_key: text('answer_key').notNull(),
    explanation: text('explanation').notNull(),
    difficulty: text('difficulty').notNull(),
  },
  (table) => [
    index('questions_user_id_idx').on(table.user_id),
    index('questions_session_id_idx').on(table.session_id),
  ],
);

export const attempts = pgTable(
  'attempts',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    quiz_id: text('quiz_id'),
    score: doublePrecision('score').notNull(),
    answers: jsonb('answers').$type<AttemptAnswer[]>().notNull(),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('attempts_user_id_idx').on(table.user_id),
    index('attempts_session_id_idx').on(table.session_id),
    uniqueIndex('attempts_quiz_user_uidx').on(table.quiz_id, table.user_id),
  ],
);

export const quizzes = pgTable(
  'quizzes',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    source_attempt_id: text('source_attempt_id'),
    question_ids: jsonb('question_ids').$type<string[]>().notNull(),
    requested_count: integer('requested_count').notNull(),
    answers: jsonb('answers').$type<AttemptAnswer[]>().notNull().default([]),
    submitted_attempt_id: text('submitted_attempt_id'),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('quizzes_user_id_idx').on(table.user_id),
    index('quizzes_session_id_idx').on(table.session_id),
    uniqueIndex('quizzes_source_attempt_user_uidx').on(table.source_attempt_id, table.user_id),
  ],
);

export const mergeDrafts = pgTable(
  'merge_drafts',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    document_id: text('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    operations_json: jsonb('operations_json').$type<MergeOperation[]>().notNull(),
    status: text('status').notNull().default('pending'),
  },
  (table) => [
    index('merge_drafts_user_id_idx').on(table.user_id),
    index('merge_drafts_session_id_idx').on(table.session_id),
    uniqueIndex('merge_drafts_doc_user_pending_uidx')
      .on(table.document_id, table.user_id)
      .where(sql`${table.status} = 'pending'`),
  ],
);

export const deletedSubtrees = pgTable(
  'deleted_subtrees',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    root_node_id: text('root_node_id').notNull(),
    snapshot_json: jsonb('snapshot_json').$type<DeletedSubtreeSnapshot>().notNull(),
    restored_at: timestamp('restored_at', { withTimezone: true }),
    expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    index('deleted_subtrees_user_session_idx').on(table.user_id, table.session_id),
    index('deleted_subtrees_expires_at_idx').on(table.expires_at),
  ],
);

export const editorOpReceipts = pgTable(
  'editor_op_receipts',
  {
    user_id: text('user_id').notNull(),
    op_id: text('op_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    fingerprint: text('fingerprint').notNull(),
    result_json: jsonb('result_json').$type<Record<string, unknown>>().notNull(),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.user_id, table.op_id] }),
    index('editor_op_receipts_user_session_idx').on(table.user_id, table.session_id),
    index('editor_op_receipts_expires_at_idx').on(table.expires_at),
  ],
);

export const pendingUploads = pgTable(
  'pending_uploads',
  {
    id: text('id').primaryKey(),
    user_id: text('user_id').notNull(),
    session_id: text('session_id')
      .notNull()
      .references(() => sessions.id, { onDelete: 'cascade' }),
    storage_path: text('storage_path').notNull().unique(),
    usage_log_id: text('usage_log_id'),
    status: text('status').notNull().default('pending'),
    expires_at: timestamp('expires_at', { withTimezone: true }).notNull(),
    finalized_document_id: text('finalized_document_id'),
    object_deleted_at: timestamp('object_deleted_at', { withTimezone: true }),
    created_at: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('pending_uploads_status_expires_idx').on(table.status, table.expires_at),
    index('pending_uploads_user_session_idx').on(table.user_id, table.session_id),
    check(
      'pending_uploads_status_check',
      sql`${table.status} IN ('pending', 'finalized', 'expired', 'cancelled')`,
    ),
    check(
      'pending_uploads_finalized_doc_check',
      sql`${table.finalized_document_id} IS NULL OR ${table.status} = 'finalized'`,
    ),
  ],
);
