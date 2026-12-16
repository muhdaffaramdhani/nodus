import type { AppEnv } from '../config/env.js';
import { LlmService } from './client.js';
import { MockLlmProvider } from './mock-provider.js';
import { OpenAICompatLlmProvider, type FetchLike } from './openai-compat-provider.js';

export function createLlmService(env: AppEnv, fetchImpl?: FetchLike): LlmService {
  if (env.LLM_MODE === 'mock') {
    return new LlmService(new MockLlmProvider(), env);
  }

  if (!env.LLM_API_KEY) {
    throw new Error('LLM_API_KEY wajib diisi saat LLM_MODE=live');
  }

  const provider = new OpenAICompatLlmProvider({
    baseUrl: env.LLM_BASE_URL,
    apiKey: env.LLM_API_KEY,
    timeoutMs: env.LLM_TIMEOUT_MS,
    fetchImpl,
  });

  return new LlmService(provider, env);
}

export * from './types.js';
export * from './client.js';
export * from './prompts.js';
export * from './mock-provider.js';
export * from './openai-compat-provider.js';
export * from './openai-compat-adapter.js';
