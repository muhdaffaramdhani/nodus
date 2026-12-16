import { buildOpenAICompatPayload, parseOpenAICompatResponse } from './openai-compat-adapter.js';
import {
  LlmProviderError,
  LlmTransientError,
  type LlmCompletionRequest,
  type LlmCompletionResponse,
  type LlmProvider,
} from './types.js';

export type FetchLike = typeof fetch;

export interface OpenAICompatProviderOptions {
  baseUrl: string;
  apiKey: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
}

export class OpenAICompatLlmProvider implements LlmProvider {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: FetchLike;

  constructor(options: OpenAICompatProviderOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async generate(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify(buildOpenAICompatPayload(request)),
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new LlmTransientError(`Permintaan LLM timeout setelah ${this.timeoutMs}ms`);
      }
      throw new LlmTransientError(
        `Kesalahan jaringan saat menghubungi LLM: ${error instanceof Error ? error.message : String(error)}`,
      );
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      if (response.status === 429 || response.status >= 500) {
        throw new LlmTransientError(
          `LLM sementara gagal (HTTP ${response.status}): ${errText.slice(0, 200)}`,
          response.status,
        );
      }
      throw new LlmProviderError(
        `Permintaan LLM ditolak (HTTP ${response.status}): ${errText.slice(0, 200)}`,
        response.status,
      );
    }

    const body: unknown = await response.json().catch(() => {
      throw new LlmTransientError('Respons HTTP dari LLM bukan JSON yang dapat dibaca');
    });

    return parseOpenAICompatResponse(body, request.model);
  }
}
