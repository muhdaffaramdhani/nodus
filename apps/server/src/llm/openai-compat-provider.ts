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

  private async sendOnce(request: LlmCompletionRequest): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);

    try {
      return await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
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
  }

  async generate(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    const candidates: LlmCompletionRequest[] = [request];
    const mode = request.responseFormatMode ?? (request.jsonSchema ? 'json_schema' : 'none');
    if (mode === 'json_schema') {
      candidates.push({ ...request, responseFormatMode: 'json_object' });
      candidates.push({ ...request, responseFormatMode: 'none' });
    } else if (mode === 'json_object') {
      candidates.push({ ...request, responseFormatMode: 'none' });
    }

    let response: Response | null = null;
    for (let i = 0; i < candidates.length; i++) {
      response = await this.sendOnce(candidates[i]!);
      if (response.status !== 400 || i === candidates.length - 1) {
        break;
      }
    }

    if (!response) {
      throw new LlmTransientError('Tidak ada respons dari penyedia LLM.');
    }

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      if (
        response.status === 429 ||
        response.status >= 500 ||
        (response.status === 400 && errText.includes('upstream_invalid_request'))
      ) {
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
