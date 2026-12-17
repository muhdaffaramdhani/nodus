import { randomUUID } from 'node:crypto';
import type { Context } from 'hono';

/**
 * Menghapus pola token, kredensial URI database, dan API key dari pesan log.
 */
export function sanitizeErrorMessage(raw: string): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [REDACTED]')
    .replace(/(postgres(?:ql)?:\/\/[^:\s]+:)[^@\s]+@/gi, '$1[REDACTED]@')
    .replace(/([?&](?:token|key|apikey|api_key|secret|password)=)[^&\s]+/gi, '$1[REDACTED]')
    .replace(/\b(?:sk|sb|eyJ)[A-Za-z0-9\-._]{12,}\b/g, '[REDACTED_TOKEN]');
}

export function logServerError(err: unknown, c: Context): string {
  const requestId =
    c.req.header('x-vercel-id')?.trim() || c.req.header('x-request-id')?.trim() || randomUUID();

  const auth = c.get('auth') as { userId?: string } | undefined;
  const errorName = err instanceof Error ? err.name : 'UnknownError';
  const rawMessage = err instanceof Error ? err.message : String(err);

  const entry = {
    level: 'error',
    timestamp: new Date().toISOString(),
    request_id: requestId,
    method: c.req.method,
    path: c.req.path,
    user_id: auth?.userId ?? null,
    error_name: errorName,
    message: sanitizeErrorMessage(rawMessage),
  };

  console.error(JSON.stringify(entry));
  return requestId;
}
