export type LlmTaskKind = 'extract' | 'merge' | 'quiz' | 'light';

export type LlmContentPart =
  { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | LlmContentPart[];
}

export interface LlmJsonSchemaSpec {
  name: string;
  schema: Record<string, unknown>;
}

export type LlmResponseFormatMode = 'json_schema' | 'json_object' | 'none';

export interface LlmCompletionRequest {
  model: string;
  messages: LlmMessage[];
  temperature?: number;
  maxTokens?: number;
  schemaName?: string;
  jsonSchema?: LlmJsonSchemaSpec;
  responseFormatMode?: LlmResponseFormatMode;
}

export interface LlmCompletionResponse {
  text: string;
  tokens_in: number;
  tokens_out: number;
  model: string;
}

export interface LlmProvider {
  generate(request: LlmCompletionRequest): Promise<LlmCompletionResponse>;
}

/**
 * Error sementara (jaringan, timeout, HTTP 429, atau HTTP 5xx)
 * yang memicu perpindahan ke model cadangan.
 */
export class LlmTransientError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'LlmTransientError';
    this.status = status;
  }
}

/**
 * Error non-sementara dari penyedia API (mis. 400/401/403).
 */
export class LlmProviderError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'LlmProviderError';
    this.status = status;
  }
}

/**
 * Error saat JSON tidak valid atau gagal validasi Zod setelah batas retry.
 */
export class LlmValidationError extends Error {
  readonly details: string[];

  constructor(message: string, details: string[] = []) {
    super(message);
    this.name = 'LlmValidationError';
    this.details = details;
  }
}
