import type { DocumentFileType, DocumentStatus } from '@nodus/shared';

export interface SessionItem {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  document_count: number;
  node_count: number;
}

export interface DocumentItem {
  id: string;
  user_id: string;
  session_id: string;
  file_name: string;
  file_type: DocumentFileType;
  order_no: number;
  page_count: number | null;
  status: DocumentStatus;
  error_message: string | null;
  storage_path: string;
  created_at: string;
}

export interface UploadLimits {
  max_upload_bytes: number;
  max_upload_pages: number;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...init?.headers,
    },
    ...init,
  });

  const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(body.error ?? `Permintaan gagal (HTTP ${res.status})`);
  }
  return body;
}

export async function listSessions(): Promise<SessionItem[]> {
  const data = await requestJson<{ sessions: SessionItem[] }>('/api/sessions');
  return data.sessions;
}

export async function createSession(title: string): Promise<SessionItem> {
  const data = await requestJson<{ session: SessionItem }>('/api/sessions', {
    method: 'POST',
    body: JSON.stringify({ title }),
  });
  return data.session;
}

export async function renameSession(sessionId: string, title: string): Promise<SessionItem> {
  const data = await requestJson<{ session: SessionItem }>(`/api/sessions/${sessionId}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  });
  return data.session;
}

export async function deleteSession(sessionId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/sessions/${sessionId}`, {
    method: 'DELETE',
  });
}

export async function getSession(sessionId: string): Promise<SessionItem> {
  const data = await requestJson<{ session: SessionItem }>(`/api/sessions/${sessionId}`);
  return data.session;
}

export async function listDocuments(
  sessionId: string,
): Promise<{ documents: DocumentItem[]; limits: UploadLimits }> {
  return requestJson<{ documents: DocumentItem[]; limits: UploadLimits }>(
    `/api/sessions/${sessionId}/documents`,
  );
}

export async function uploadDocument(sessionId: string, file: File): Promise<DocumentItem> {
  const formData = new FormData();
  formData.append('file', file);

  const res = await fetch(`/api/sessions/${sessionId}/documents`, {
    method: 'POST',
    body: formData,
  });

  const body = (await res.json().catch(() => ({}))) as { error?: string; document?: DocumentItem };
  if (!res.ok || !body.document) {
    throw new Error(body.error ?? `Gagal mengunggah dokumen (HTTP ${res.status})`);
  }
  return body.document;
}

export async function deleteDocument(documentId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/documents/${documentId}`, {
    method: 'DELETE',
  });
}
