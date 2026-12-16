import { z } from 'zod';
import {
  LlmValidationError,
  type LlmCompletionRequest,
  type LlmCompletionResponse,
} from './types.js';

const openAICompatResponseSchema = z.object({
  model: z.string().optional(),
  choices: z
    .array(
      z.object({
        message: z.object({
          content: z.string().nullable().optional(),
        }),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().int().nonnegative().optional(),
      completion_tokens: z.number().int().nonnegative().optional(),
    })
    .optional(),
});

export interface OpenAICompatPayload {
  model: string;
  messages: LlmCompletionRequest['messages'];
  temperature?: number;
  max_tokens?: number;
  response_format?:
    | { type: 'json_object' }
    | {
        type: 'json_schema';
        json_schema: {
          name: string;
          strict: boolean;
          schema: Record<string, unknown>;
        };
      };
}

export function buildOpenAICompatPayload(request: LlmCompletionRequest): OpenAICompatPayload {
  const payload: OpenAICompatPayload = {
    model: request.model,
    messages: request.messages,
  };

  if (request.temperature !== undefined) {
    payload.temperature = request.temperature;
  }

  if (request.maxTokens !== undefined) {
    payload.max_tokens = request.maxTokens;
  }

  const mode = request.responseFormatMode ?? (request.jsonSchema ? 'json_schema' : 'none');
  if (mode === 'json_schema' && request.jsonSchema) {
    payload.response_format = {
      type: 'json_schema',
      json_schema: {
        name: request.jsonSchema.name,
        strict: true,
        schema: request.jsonSchema.schema,
      },
    };
  } else if (mode === 'json_object') {
    payload.response_format = { type: 'json_object' };
  }

  return payload;
}

export function parseOpenAICompatResponse(
  rawBody: unknown,
  requestedModel: string,
): LlmCompletionResponse {
  const parsed = openAICompatResponseSchema.safeParse(rawBody);
  if (!parsed.success) {
    throw new LlmValidationError(
      'Format respons penyedia LLM tidak sesuai spesifikasi OpenAI-compatible',
      parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
    );
  }

  const content = parsed.data.choices[0]?.message.content;
  if (!content || content.trim().length === 0) {
    throw new LlmValidationError('Respons penyedia LLM kosong');
  }

  return {
    text: content,
    tokens_in: parsed.data.usage?.prompt_tokens ?? 0,
    tokens_out: parsed.data.usage?.completion_tokens ?? 0,
    model: parsed.data.model ?? requestedModel,
  };
}
