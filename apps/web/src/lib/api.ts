export interface SessionItem {
  id: string;
  user_id: string;
  title: string;
  created_at: string;
  document_count: number;
  node_count: number;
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
