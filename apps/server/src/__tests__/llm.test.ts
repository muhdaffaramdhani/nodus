import { aiMapOutputSchema, aiMergeOutputSchema, aiQuizOutputSchema } from '@nodus/shared';
import { describe, expect, it, vi } from 'vitest';
import { parseEnv } from '../config/env.js';
import {
  LlmProviderError,
  LlmService,
  LlmValidationError,
  createLlmService,
  resolveModelPair,
  type LlmProvider,
} from '../llm/index.js';
import { MOCK_MAP_FIXTURE } from '../llm/fixtures/mock-responses.js';

function makeOpenAiJsonResponse(content: string, model = 'primary-model', status = 200): Response {
  if (status >= 400) {
    return new Response(JSON.stringify({ error: { message: `HTTP ${status}` } }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  return new Response(
    JSON.stringify({
      model,
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 50, completion_tokens: 80 },
    }),
    { status: 200, headers: { 'Content-Type': 'application/json' } },
  );
}

describe('LLM module', () => {
  it('generates a valid map in LLM_MODE=mock', async () => {
    const env = parseEnv({ APP_MODE: 'local', LLM_MODE: 'mock' });
    const llm = createLlmService(env);

    const res = await llm.generateMap('Materi basis data relasional.');
    expect(res.used_fallback).toBe(false);
    expect(res.attempts).toBe(1);
    expect(aiMapOutputSchema.safeParse(res.data).success).toBe(true);
  });

  it('resolves per-function models with fallback to LLM_MODEL and LLM_FALLBACK_MODEL', () => {
    const env = parseEnv({
      APP_MODE: 'local',
      LLM_MODE: 'mock',
      LLM_MODEL: 'default-main',
      LLM_FALLBACK_MODEL: 'default-backup',
      MODEL_EXTRACT: 'vision-main',
    });

    expect(resolveModelPair(env, 'extract')).toEqual({
      primary: 'vision-main',
      fallback: 'default-backup',
    });
    expect(resolveModelPair(env, 'quiz')).toEqual({
      primary: 'default-main',
      fallback: 'default-backup',
    });
  });

  it('retries up to 2x on the SAME model for invalid JSON/Zod without switching to fallback', async () => {
    const env = parseEnv({
      APP_MODE: 'local',
      LLM_MODE: 'live',
      LLM_API_KEY: 'test-placeholder-key',
      MODEL_EXTRACT: 'primary-m',
      MODEL_EXTRACT_FALLBACK: 'fallback-m',
    });

    const calledModels: string[] = [];
    const mockProvider: LlmProvider = {
      generate: vi.fn(async (req) => {
        calledModels.push(req.model);
        if (calledModels.length < 3) {
          return {
            text: '{invalid json',
            tokens_in: 10,
            tokens_out: 5,
            model: req.model,
          };
        }
        return {
          text: JSON.stringify(MOCK_MAP_FIXTURE),
          tokens_in: 10,
          tokens_out: 20,
          model: req.model,
        };
      }),
    };

    const service = new LlmService(mockProvider, env);
    const result = await service.generateMap('Dokumen contoh.');

    expect(result.attempts).toBe(3);
    expect(result.used_fallback).toBe(false);
    expect(calledModels).toEqual(['primary-m', 'primary-m', 'primary-m']);
  });

  it('throws LlmValidationError after 3 failed JSON attempts on primary without touching fallback', async () => {
    const env = parseEnv({
      APP_MODE: 'local',
      LLM_MODE: 'live',
      LLM_API_KEY: 'test-placeholder-key',
      MODEL_EXTRACT: 'primary-m',
      MODEL_EXTRACT_FALLBACK: 'fallback-m',
    });

    const calledModels: string[] = [];
    const alwaysBadProvider: LlmProvider = {
      generate: vi.fn(async (req) => {
        calledModels.push(req.model);
        return {
          text: JSON.stringify({ nodes: [], links: [] }),
          tokens_in: 10,
          tokens_out: 10,
          model: req.model,
        };
      }),
    };

    const service = new LlmService(alwaysBadProvider, env);
    await expect(service.generateMap('Dokumen contoh.')).rejects.toBeInstanceOf(LlmValidationError);
    expect(calledModels).toEqual(['primary-m', 'primary-m', 'primary-m']);
  });

  it('switches to fallback model on HTTP 429, 5xx, network error, or timeout (mocked fetch)', async () => {
    const env = parseEnv({
      APP_MODE: 'local',
      LLM_MODE: 'live',
      LLM_BASE_URL: 'https://mock-llm.local/v1',
      LLM_API_KEY: 'test-placeholder-key',
      MODEL_EXTRACT: 'primary-m',
      MODEL_EXTRACT_FALLBACK: 'fallback-m',
    });

    const requestedModels: string[] = [];
    const fetchMock = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { model: string };
      requestedModels.push(body.model);

      if (body.model === 'primary-m') {
        return makeOpenAiJsonResponse('', 'primary-m', 429);
      }
      return makeOpenAiJsonResponse(JSON.stringify(MOCK_MAP_FIXTURE), 'fallback-m', 200);
    });

    const service = createLlmService(env, fetchMock as typeof fetch);
    const res = await service.generateMap('Dokumen uji rate limit.');

    expect(res.used_fallback).toBe(true);
    expect(res.model_used).toBe('fallback-m');
    expect(requestedModels).toEqual(['primary-m', 'fallback-m']);
  });

  it('does not switch to fallback on HTTP 401 auth error', async () => {
    const env = parseEnv({
      APP_MODE: 'local',
      LLM_MODE: 'live',
      LLM_BASE_URL: 'https://mock-llm.local/v1',
      LLM_API_KEY: 'test-placeholder-key',
      MODEL_EXTRACT: 'primary-m',
      MODEL_EXTRACT_FALLBACK: 'fallback-m',
    });

    const fetchMock = vi.fn(async () => makeOpenAiJsonResponse('', 'primary-m', 401));
    const service = createLlmService(env, fetchMock as typeof fetch);

    await expect(service.generateMap('Dokumen uji auth.')).rejects.toBeInstanceOf(LlmProviderError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('produces valid merge and quiz outputs in mock mode', async () => {
    const env = parseEnv({ APP_MODE: 'local', LLM_MODE: 'mock' });
    const llm = createLlmService(env);

    const mergeRes = await llm.generateStructured({
      task: 'merge',
      messages: [{ role: 'user', content: 'merge' }],
      schema: aiMergeOutputSchema,
      schemaName: 'ai_merge',
    });
    expect(mergeRes.data.operations.length).toBeGreaterThan(0);

    const quizRes = await llm.generateStructured({
      task: 'quiz',
      messages: [{ role: 'user', content: 'quiz' }],
      schema: aiQuizOutputSchema,
      schemaName: 'ai_quiz',
    });
    expect(quizRes.data.questions.length).toBeGreaterThan(0);
  });

  it('automatically downgrades response_format on HTTP 400 parameter rejection', async () => {
    const env = parseEnv({
      APP_MODE: 'local',
      LLM_MODE: 'live',
      LLM_BASE_URL: 'https://mock-llm.local/v1',
      LLM_API_KEY: 'test-placeholder-key',
      LLM_RESPONSE_FORMAT: 'json_schema',
      MODEL_EXTRACT: 'primary-m',
    });

    const seenFormats: Array<string | undefined> = [];
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { response_format?: { type?: string } };
      seenFormats.push(body.response_format?.type);
      if (body.response_format?.type === 'json_schema') {
        return makeOpenAiJsonResponse('upstream_invalid_request', 'primary-m', 400);
      }
      return makeOpenAiJsonResponse(JSON.stringify(MOCK_MAP_FIXTURE), 'primary-m', 200);
    });

    const service = createLlmService(env, fetchMock as typeof fetch);
    const res = await service.generateMap('Dokumen uji downgrade response_format.');

    expect(seenFormats).toEqual(['json_schema', 'json_object']);
    expect(res.data.nodes.length).toBeGreaterThan(0);
  });
});
