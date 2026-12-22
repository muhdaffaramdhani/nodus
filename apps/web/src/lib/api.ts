import type {
  AdminUsageSummary,
  AllowlistEntry,
  ApplyMergeResponse,
  AttemptResultResponse,
  BatchPositionsRequest,
  CreateAllowlistEntryInput,
  CreateLinkRequest,
  CreateNodeRequest,
  DeleteDocumentPreviewResponse,
  DeleteDocumentResponse,
  DeleteLinkResponse,
  DeleteNodePreviewResponse,
  DeleteNodeResponse,
  DocumentFileType,
  DocumentStatus,
  GenerateQuizRequest,
  ImportMapResponse,
  MergeDraft,
  MoveNodePositionRequest,
  ResetQuotaRequest,
  ResetQuotaResponse,
  PublicQuizQuestion,
  RequestUploadUrlResponse,
  ResetLayoutResponse,
  RestoreSubtreeRequest,
  RestoreSubtreeResponse,
  RetryWrongResponse,
  SessionAttemptsResponse,
  SubmitAttemptResponse,
  UpdateAllowlistEntryInput,
  UpdateNodeRequest,
} from '@nodus/shared';

import { getAuthAccessToken, isHostedMode, notifyUnauthorized } from './auth-token';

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
  completed_chunks?: number;
  total_chunks?: number;
  created_at: string;
}

export interface ProcessDocumentStepResponse {
  done: boolean;
  mode: 'extract' | 'merge';
  document: DocumentItem;
  completed_chunks: number;
  total_chunks: number;
  operations_count?: number;
  suggested_session_title?: string;
  message?: string;
}

export interface UploadLimits {
  max_upload_bytes: number;
  max_upload_pages: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly retryAfterSeconds?: number;

  constructor(status: number, message: string, retryAfterSeconds?: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export function parseRetryAfterSeconds(headerValue: string | null): number | undefined {
  if (!headerValue) {
    return undefined;
  }
  const parsed = Number.parseInt(headerValue.trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return undefined;
  }
  return Math.min(60, parsed);
}

export function sleepWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Dibatalkan', 'AbortError'));
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Dibatalkan', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function requestJson<T>(
  url: string,
  init?: RequestInit & { skipAutoRetry429?: boolean },
): Promise<T> {
  const { skipAutoRetry429, ...fetchInit } = init ?? {};
  const token = getAuthAccessToken();

  const doFetch = () =>
    fetch(url, {
      ...fetchInit,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...fetchInit.headers,
      },
    });

  let res = await doFetch();
  if (res.status === 429 && !skipAutoRetry429) {
    const retryAfter = parseRetryAfterSeconds(res.headers.get('Retry-After'));
    if (retryAfter !== undefined) {
      await sleepWithAbort(retryAfter * 1000, fetchInit.signal ?? undefined);
      res = await doFetch();
    }
  }

  if (res.status === 401) {
    notifyUnauthorized();
  }

  const body = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    const retryAfter =
      res.status === 429 ? parseRetryAfterSeconds(res.headers.get('Retry-After')) : undefined;
    throw new ApiError(
      res.status,
      body.error ?? `Permintaan gagal (HTTP ${res.status})`,
      retryAfter,
    );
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

export async function importSessionFromJson(rawJsonText: string): Promise<
  ImportMapResponse & {
    session: ImportMapResponse['session'] & { document_count: number; node_count: number };
  }
> {
  return requestJson(`/api/sessions/import-json`, {
    method: 'POST',
    body: rawJsonText,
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

interface UploadProgressResult {
  status: number;
  ok: boolean;
  responseText: string;
}

function sendWithUploadProgress(
  method: 'POST' | 'PUT',
  url: string,
  body: FormData | File,
  headers: Record<string, string> | undefined,
  onProgress: ((percent: number) => void) | undefined,
  minPercent: number,
  maxPercent: number,
): Promise<UploadProgressResult> {
  if (typeof XMLHttpRequest === 'undefined') {
    return fetch(url, { method, headers, body }).then(async (res) => ({
      status: res.status,
      ok: res.ok,
      responseText: await res.text().catch(() => ''),
    }));
  }

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    if (headers) {
      for (const [key, val] of Object.entries(headers)) {
        xhr.setRequestHeader(key, val);
      }
    }

    xhr.upload.onprogress = (event) => {
      if (!onProgress || !event.lengthComputable || event.total <= 0) {
        return;
      }
      const ratio = Math.min(1, Math.max(0, event.loaded / event.total));
      const pct = Math.round(minPercent + ratio * (maxPercent - minPercent));
      onProgress(pct);
    };

    xhr.onload = () => {
      resolve({
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        responseText: xhr.responseText ?? '',
      });
    };

    xhr.onerror = () => {
      reject(new Error('Koneksi terputus saat mengunggah berkas.'));
    };

    xhr.send(body);
  });
}

export async function uploadDocument(
  sessionId: string,
  file: File,
  onProgress?: (percent: number) => void,
): Promise<DocumentItem> {
  onProgress?.(2);

  if (isHostedMode()) {
    const uploadSpec = await requestJson<RequestUploadUrlResponse>(
      `/api/sessions/${sessionId}/documents/upload-url`,
      {
        method: 'POST',
        body: JSON.stringify({
          file_name: file.name,
          file_size: file.size,
        }),
      },
    );
    onProgress?.(8);

    const putRes = await sendWithUploadProgress(
      'PUT',
      uploadSpec.upload_url,
      file,
      { 'Content-Type': file.type || 'application/octet-stream' },
      onProgress,
      8,
      92,
    );
    if (!putRes.ok) {
      throw new Error(`Gagal mengunggah berkas ke penyimpanan (HTTP ${putRes.status})`);
    }
    onProgress?.(95);

    const finalized = await requestJson<{ document: DocumentItem }>(
      `/api/sessions/${sessionId}/documents/finalize`,
      {
        method: 'POST',
        body: JSON.stringify({
          upload_id: uploadSpec.upload_id,
          file_name: file.name,
        }),
      },
    );
    onProgress?.(100);
    return finalized.document;
  }

  const formData = new FormData();
  formData.append('file', file);
  const token = getAuthAccessToken();

  const res = await sendWithUploadProgress(
    'POST',
    `/api/sessions/${sessionId}/documents`,
    formData,
    token ? { Authorization: `Bearer ${token}` } : undefined,
    onProgress,
    5,
    95,
  );

  if (res.status === 401) {
    notifyUnauthorized();
  }

  let body: { error?: string; document?: DocumentItem } = {};
  try {
    body = JSON.parse(res.responseText) as { error?: string; document?: DocumentItem };
  } catch {
    body = {};
  }
  if (!res.ok || !body.document) {
    throw new Error(body.error ?? `Gagal mengunggah dokumen (HTTP ${res.status})`);
  }
  onProgress?.(100);
  return body.document;
}

export async function getDocumentDeletePreview(
  documentId: string,
): Promise<DeleteDocumentPreviewResponse> {
  return requestJson<DeleteDocumentPreviewResponse>(`/api/documents/${documentId}/delete-preview`);
}

export async function processDocumentStep(
  sessionId: string,
  documentId: string,
  expectedChunk: number,
  signal?: AbortSignal,
): Promise<ProcessDocumentStepResponse> {
  return requestJson<ProcessDocumentStepResponse>(
    `/api/sessions/${sessionId}/documents/${documentId}/process`,
    {
      method: 'POST',
      body: JSON.stringify({ expected_chunk: expectedChunk }),
      signal,
      skipAutoRetry429: true,
    },
  );
}

export async function deleteDocument(documentId: string): Promise<DeleteDocumentResponse> {
  return requestJson<DeleteDocumentResponse>(`/api/documents/${documentId}`, {
    method: 'DELETE',
  });
}

export interface SplitDocumentToSessionResponse {
  session: SessionItem;
  document_id: string;
}

export async function splitDocumentToSession(
  documentId: string,
  title: string,
): Promise<SplitDocumentToSessionResponse> {
  return requestJson<SplitDocumentToSessionResponse>(
    `/api/documents/${documentId}/split-to-session`,
    {
      method: 'POST',
      body: JSON.stringify({ title }),
    },
  );
}

export async function createManualNode(
  sessionId: string,
  payload: CreateNodeRequest,
): Promise<MapNodeItem> {
  const body = await requestJson<{ node: MapNodeItem }>(`/api/sessions/${sessionId}/nodes`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return body.node;
}

export async function updateNode(nodeId: string, payload: UpdateNodeRequest): Promise<MapNodeItem> {
  const body = await requestJson<{ node: MapNodeItem }>(`/api/nodes/${nodeId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return body.node;
}

export async function getDeleteNodePreview(nodeId: string): Promise<DeleteNodePreviewResponse> {
  return requestJson<DeleteNodePreviewResponse>(`/api/nodes/${nodeId}/delete-preview`);
}

export async function deleteNode(nodeId: string, opId?: string): Promise<DeleteNodeResponse> {
  const qs = opId ? `?op_id=${encodeURIComponent(opId)}` : '';
  return requestJson<DeleteNodeResponse>(`/api/nodes/${nodeId}${qs}`, {
    method: 'DELETE',
  });
}

export async function restoreSubtree(
  sessionId: string,
  payload: RestoreSubtreeRequest,
): Promise<RestoreSubtreeResponse> {
  return requestJson<RestoreSubtreeResponse>(`/api/sessions/${sessionId}/restore-subtree`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function updateBatchPositions(
  sessionId: string,
  payload: BatchPositionsRequest,
): Promise<{ ok: true; updated_count: number }> {
  return requestJson<{ ok: true; updated_count: number }>(
    `/api/sessions/${sessionId}/positions-batch`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export async function updateNodePosition(
  nodeId: string,
  payload: MoveNodePositionRequest,
): Promise<MapNodeItem> {
  const body = await requestJson<{ node: MapNodeItem }>(`/api/nodes/${nodeId}/position`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return body.node;
}

export async function resetSessionLayout(sessionId: string): Promise<ResetLayoutResponse> {
  return requestJson<ResetLayoutResponse>(`/api/sessions/${sessionId}/reset-layout`, {
    method: 'POST',
  });
}

export async function createManualLink(
  sessionId: string,
  payload: CreateLinkRequest,
): Promise<MapLinkItem> {
  const body = await requestJson<{ link: MapLinkItem }>(`/api/sessions/${sessionId}/links`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return body.link;
}

export async function deleteManualLink(linkId: string, opId?: string): Promise<DeleteLinkResponse> {
  const qs = opId ? `?op_id=${encodeURIComponent(opId)}` : '';
  return requestJson<DeleteLinkResponse>(`/api/links/${linkId}${qs}`, {
    method: 'DELETE',
  });
}

export interface MapNodeItem {
  id: string;
  session_id: string;
  parent_id: string | null;
  label: string;
  detail: string;
  level: number;
  source_doc_id: string | null;
  source_doc_ids?: string[];
  source_page: number | null;
  edited_by_user: boolean;
  pos_x: number;
  pos_y: number;
}

export interface MapLinkItem {
  id: string;
  session_id: string;
  from_node: string;
  to_node: string;
  label: string;
}

export interface SessionMapResponse {
  nodes: MapNodeItem[];
  links: MapLinkItem[];
}

export async function getSessionMap(sessionId: string): Promise<SessionMapResponse> {
  return requestJson<SessionMapResponse>(`/api/sessions/${sessionId}/map`);
}

export interface GenerateQuizResponse {
  quiz_id: string;
  requested_count: number;
  generated_count: number;
  questions: PublicQuizQuestion[];
}

export interface CheckedAnswerItem {
  question_id: string;
  selected_answer: string;
  is_correct: boolean;
  correct_answer: string;
  explanation: string;
}

export interface GetQuizResponse {
  quiz_id: string;
  session_id: string;
  requested_count: number;
  generated_count: number;
  questions: PublicQuizQuestion[];
  checked_answers: CheckedAnswerItem[];
}

export async function generateQuiz(
  sessionId: string,
  payload: Partial<GenerateQuizRequest>,
): Promise<GenerateQuizResponse> {
  return requestJson<GenerateQuizResponse>(`/api/sessions/${sessionId}/generate-quiz`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function getQuiz(quizId: string): Promise<GetQuizResponse> {
  return requestJson<GetQuizResponse>(`/api/quizzes/${quizId}`);
}

export async function checkQuizAnswer(
  quizId: string,
  payload: { question_id: string; selected_answer: string },
): Promise<CheckedAnswerItem> {
  return requestJson<CheckedAnswerItem>(`/api/quizzes/${quizId}/check`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
}

export async function submitQuizAttempt(quizId: string): Promise<SubmitAttemptResponse> {
  return requestJson<SubmitAttemptResponse>(`/api/quizzes/${quizId}/submit-attempt`, {
    method: 'POST',
  });
}

export async function getAttemptResult(attemptId: string): Promise<AttemptResultResponse> {
  return requestJson<AttemptResultResponse>(`/api/attempts/${attemptId}`);
}

export async function listSessionAttempts(sessionId: string): Promise<SessionAttemptsResponse> {
  return requestJson<SessionAttemptsResponse>(`/api/sessions/${sessionId}/attempts`);
}

export async function retryWrongQuestions(attemptId: string): Promise<RetryWrongResponse> {
  return requestJson<RetryWrongResponse>(`/api/attempts/${attemptId}/retry-wrong`, {
    method: 'POST',
  });
}

export async function listPendingMergeDrafts(sessionId: string): Promise<MergeDraft[]> {
  const data = await requestJson<{ drafts: MergeDraft[] }>(
    `/api/sessions/${sessionId}/merge-drafts`,
  );
  return data.drafts;
}

export async function listAdminAllowlist(): Promise<AllowlistEntry[]> {
  const data = await requestJson<{ entries: AllowlistEntry[] }>('/api/admin/allowlist');
  return data.entries;
}

export async function createAdminAllowlistEntry(
  payload: CreateAllowlistEntryInput,
): Promise<AllowlistEntry> {
  const data = await requestJson<{ entry: AllowlistEntry }>('/api/admin/allowlist', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  return data.entry;
}

export async function updateAdminAllowlistEntry(
  email: string,
  payload: UpdateAllowlistEntryInput,
): Promise<AllowlistEntry> {
  const data = await requestJson<{ entry: AllowlistEntry }>(
    `/api/admin/allowlist/${encodeURIComponent(email)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
  return data.entry;
}

export async function deleteAdminAllowlistEntry(email: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/admin/allowlist/${encodeURIComponent(email)}`, {
    method: 'DELETE',
  });
}

export async function getAdminUsageSummary(): Promise<AdminUsageSummary> {
  return requestJson<AdminUsageSummary>('/api/admin/usage');
}

export async function resetAdminQuota(payload: ResetQuotaRequest): Promise<ResetQuotaResponse> {
  return requestJson<ResetQuotaResponse>('/api/admin/quota/reset', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function applyMergeDraft(
  draftId: string,
  selectedIndices: number[],
): Promise<ApplyMergeResponse> {
  return requestJson<ApplyMergeResponse>(`/api/merge-drafts/${draftId}/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ selected_indices: selectedIndices }),
  });
}

export async function rejectMergeDraft(draftId: string): Promise<void> {
  await requestJson<{ ok: boolean }>(`/api/merge-drafts/${draftId}/reject`, {
    method: 'POST',
  });
}
