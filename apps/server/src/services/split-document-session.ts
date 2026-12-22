import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { AppDatabase } from '../db/index.js';
import { documents, mergeDrafts, nodeSources, sessions } from '../db/schema.js';
import { getDocumentById } from '../repositories/index.js';

export class SplitDocumentSessionError extends Error {
  constructor(
    public readonly statusCode: 404 | 409,
    message: string,
  ) {
    super(message);
    this.name = 'SplitDocumentSessionError';
  }
}

export function formatSuggestedTitleFromFileName(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^.]+$/, '');
  const spaced = withoutExt.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!spaced) {
    return 'Sesi Belajar Baru';
  }
  return spaced
    .split(' ')
    .map((word) => (word.length > 0 ? word[0]!.toUpperCase() + word.slice(1) : ''))
    .join(' ')
    .slice(0, 200);
}

export async function splitDocumentToNewSession(params: {
  userId: string;
  db: AppDatabase;
  documentId: string;
  title: string;
}) {
  const { userId, db, documentId, title } = params;

  const doc = await getDocumentById(userId, db, documentId);
  if (!doc) {
    throw new SplitDocumentSessionError(404, 'Dokumen tidak ditemukan');
  }

  if (doc.status === 'processing') {
    throw new SplitDocumentSessionError(409, 'Dokumen sedang diproses, tunggu hingga selesai.');
  }

  const newSessionId = randomUUID();

  const createdSession = await db.transaction(async (tx) => {
    const existingSources = await tx
      .select({ node_id: nodeSources.node_id })
      .from(nodeSources)
      .where(and(eq(nodeSources.user_id, userId), eq(nodeSources.document_id, documentId)))
      .limit(1);

    if (existingSources.length > 0) {
      throw new SplitDocumentSessionError(
        409,
        'Dokumen sudah terhubung ke simpul pada sesi ini dan tidak dapat dipindahkan.',
      );
    }

    const [inserted] = await tx
      .insert(sessions)
      .values({
        id: newSessionId,
        user_id: userId,
        title: title.trim(),
      })
      .returning();

    if (!inserted) {
      throw new Error('Gagal membuat sesi baru.');
    }

    await tx
      .delete(mergeDrafts)
      .where(and(eq(mergeDrafts.user_id, userId), eq(mergeDrafts.document_id, documentId)));

    await tx
      .update(documents)
      .set({
        session_id: newSessionId,
        status: 'uploaded',
        completed_chunks: 0,
        total_chunks: 0,
        partial_state_json: null,
        processing_lock_until: null,
        error_message: null,
      })
      .where(and(eq(documents.id, documentId), eq(documents.user_id, userId)));

    return inserted;
  });

  return {
    session: {
      id: createdSession.id,
      user_id: createdSession.user_id,
      title: createdSession.title,
      created_at: createdSession.created_at.toISOString(),
    },
    document_id: documentId,
  };
}
