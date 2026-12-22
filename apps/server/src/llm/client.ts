import { aiMapOutputSchema, getAiMapJsonSchema, type AiMapOutput } from '@nodus/shared';
import { z } from 'zod';
import type { AppEnv } from '../config/env.js';
import { buildExtractMapPrompt, buildSuggestSessionTitlePrompt } from './prompts.js';
import {
  LlmProviderError,
  LlmTransientError,
  LlmValidationError,
  type LlmMessage,
  type LlmProvider,
  type LlmTaskKind,
} from './types.js';

export interface ModelPair {
  primary: string;
  fallback?: string;
}

export function resolveModelPair(env: AppEnv, task: LlmTaskKind): ModelPair {
  const defaultPrimary = env.LLM_MODEL ?? (env.LLM_MODE === 'mock' ? 'mock-llm' : '');
  const defaultFallback = env.LLM_FALLBACK_MODEL;

  const taskMap: Record<LlmTaskKind, { primary?: string; fallback?: string }> = {
    extract: { primary: env.MODEL_EXTRACT, fallback: env.MODEL_EXTRACT_FALLBACK },
    merge: { primary: env.MODEL_MERGE, fallback: env.MODEL_MERGE_FALLBACK },
    quiz: { primary: env.MODEL_QUIZ, fallback: env.MODEL_QUIZ_FALLBACK },
    light: { primary: env.MODEL_LIGHT, fallback: env.MODEL_LIGHT_FALLBACK },
  };

  const selected = taskMap[task];
  const primary = selected.primary ?? defaultPrimary;
  const fallback = selected.fallback ?? defaultFallback;

  if (!primary) {
    throw new Error(`Model untuk tugas "${task}" belum dikonfigurasi di environment`);
  }

  return fallback && fallback !== primary ? { primary, fallback } : { primary };
}

function stripJsonCodeFence(text: string): string {
  const trimmed = text.trim();
  const match = /^```(?:json)?\s*\n?([\s\S]*?)\n?```$/i.exec(trimmed);
  return match?.[1]?.trim() ?? trimmed;
}

export interface StructuredGenerateParams<T> {
  task: LlmTaskKind;
  messages: LlmMessage[];
  schema: z.ZodType<T>;
  schemaName: string;
  jsonSchema?: Record<string, unknown>;
  temperature?: number;
  maxValidationRetries?: number;
}

export interface StructuredGenerateResult<T> {
  data: T;
  model_used: string;
  tokens_in: number;
  tokens_out: number;
  attempts: number;
  used_fallback: boolean;
}

export class LlmService {
  private readonly provider: LlmProvider;
  private readonly env: AppEnv;

  constructor(provider: LlmProvider, env: AppEnv) {
    this.provider = provider;
    this.env = env;
  }

  async generateStructured<T>(
    params: StructuredGenerateParams<T>,
  ): Promise<StructuredGenerateResult<T>> {
    const { primary, fallback } = resolveModelPair(this.env, params.task);
    const maxRetries = params.maxValidationRetries ?? 2;

    try {
      const res = await this.executeOnModel(primary, params, maxRetries);
      return { ...res, used_fallback: false };
    } catch (error) {
      // Pindah ke model cadangan HANYA untuk error jaringan, timeout, 429, atau 5xx.
      if (
        (error instanceof LlmTransientError ||
          (error instanceof LlmProviderError && error.status === 400)) &&
        fallback
      ) {
        const res = await this.executeOnModel(fallback, params, maxRetries);
        return { ...res, used_fallback: true };
      }
      throw error;
    }
  }

  private async executeOnModel<T>(
    model: string,
    params: StructuredGenerateParams<T>,
    maxRetries: number,
  ): Promise<Omit<StructuredGenerateResult<T>, 'used_fallback'>> {
    let totalIn = 0;
    let totalOut = 0;
    let lastErrors: string[] = [];
    const currentMessages = [...params.messages];

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      const response = await this.provider.generate({
        model,
        messages: currentMessages,
        temperature: params.temperature,
        maxTokens: this.env.LLM_MAX_TOKENS,
        schemaName: params.schemaName,
        responseFormatMode: this.env.LLM_RESPONSE_FORMAT,
        jsonSchema: params.jsonSchema
          ? { name: params.schemaName, schema: params.jsonSchema }
          : undefined,
      });

      totalIn += response.tokens_in;
      totalOut += response.tokens_out;

      const cleaned = stripJsonCodeFence(response.text);
      let rawJson: unknown;
      try {
        rawJson = JSON.parse(cleaned);
      } catch (err) {
        lastErrors = [`JSON tidak valid: ${err instanceof Error ? err.message : String(err)}`];
        if (attempt <= maxRetries) {
          currentMessages.push(
            { role: 'assistant', content: response.text },
            {
              role: 'user',
              content:
                'Keluaran sebelumnya bukan JSON valid. Perbaiki dan keluarkan HANYA JSON valid sesuai skema.',
            },
          );
        }
        continue;
      }

      const validated = params.schema.safeParse(rawJson);
      if (validated.success) {
        return {
          data: validated.data,
          model_used: response.model,
          tokens_in: totalIn,
          tokens_out: totalOut,
          attempts: attempt,
        };
      }

      lastErrors = validated.error.issues.map(
        (issue) => `${issue.path.join('.') || '<root>'}: ${issue.message}`,
      );

      if (attempt <= maxRetries) {
        currentMessages.push(
          { role: 'assistant', content: response.text },
          {
            role: 'user',
            content: `JSON melanggar skema:\n- ${lastErrors.join('\n- ')}\nPerbaiki dan keluarkan HANYA JSON valid.`,
          },
        );
      }
    }

    throw new LlmValidationError(
      `Output LLM gagal validasi setelah ${maxRetries + 1} percobaan pada model ${model}`,
      lastErrors,
    );
  }

  async generateMap(documentText: string): Promise<StructuredGenerateResult<AiMapOutput>> {
    return this.generateStructured({
      task: 'extract',
      messages: buildExtractMapPrompt(documentText),
      schema: aiMapOutputSchema,
      schemaName: 'ai_map',
      jsonSchema: getAiMapJsonSchema() as Record<string, unknown>,
      temperature: 0.2,
    });
  }

  async suggestSessionTitle(documentPreview: string): Promise<string> {
    const schema = z.object({
      title: z.string().trim().min(1).max(120),
    });
    const res = await this.generateStructured({
      task: 'light',
      messages: buildSuggestSessionTitlePrompt(documentPreview),
      schema,
      schemaName: 'ai_session_title',
      jsonSchema: {
        type: 'object',
        additionalProperties: false,
        required: ['title'],
        properties: {
          title: { type: 'string' },
        },
      },
      temperature: 0.2,
    });
    return res.data.title;
  }
}
