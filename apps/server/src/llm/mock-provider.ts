import {
  MOCK_MAP_FIXTURE,
  MOCK_MERGE_FIXTURE,
  MOCK_QUIZ_FIXTURE,
} from './fixtures/mock-responses.js';
import type { LlmCompletionRequest, LlmCompletionResponse, LlmProvider } from './types.js';

export class MockLlmProvider implements LlmProvider {
  async generate(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    const schemaName = request.jsonSchema?.name ?? request.schemaName ?? '';

    let payload: unknown = MOCK_MAP_FIXTURE;
    if (schemaName === 'ai_merge') {
      payload = MOCK_MERGE_FIXTURE;
    } else if (schemaName === 'ai_quiz') {
      payload = MOCK_QUIZ_FIXTURE;
    }

    return {
      text: JSON.stringify(payload),
      tokens_in: 120,
      tokens_out: 180,
      model: request.model || 'mock-llm',
    };
  }
}
