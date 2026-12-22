import {
  MOCK_MAP_FIXTURE,
  MOCK_MERGE_FIXTURE,
  MOCK_QUIZ_FIXTURE,
} from './fixtures/mock-responses.js';
import type { LlmCompletionRequest, LlmCompletionResponse, LlmProvider } from './types.js';

function buildDynamicMockQuiz(request: LlmCompletionRequest): unknown | null {
  const userContent = request.messages.find((m) => m.role === 'user')?.content;
  if (typeof userContent !== 'string') {
    return null;
  }

  const docMatch = userContent.match(/<dokumen>\s*([\s\S]*?)\s*<\/dokumen>/);
  const countMatch = userContent.match(/Buat\s+(\d+)\s+soal/);
  if (!docMatch?.[1]) {
    return null;
  }

  try {
    const parsedNodes = JSON.parse(docMatch[1]) as Array<{
      id?: string;
      label?: string;
      detail?: string;
    }>;
    if (!Array.isArray(parsedNodes) || parsedNodes.length === 0) {
      return null;
    }

    const requestedCount = countMatch?.[1] ? Math.max(1, Number(countMatch[1])) : 3;
    const questions = Array.from({ length: requestedCount }, (_, idx) => {
      const node = parsedNodes[idx % parsedNodes.length]!;
      const nodeId = node.id ?? 'n1';
      const label = node.label ?? 'Konsep';
      const isTf = idx % 2 === 1;

      if (isTf) {
        return {
          node_id: nodeId,
          type: 'tf',
          question: `Pernyataan ${idx + 1}: "${label}" merupakan salah satu konsep utama yang dibahas pada materi sesi ini.`,
          answer_key: 'true',
          explanation: `Konsep "${label}" tercantum di dalam materi simpul terkait.`,
          difficulty: 'easy',
        };
      }

      return {
        node_id: nodeId,
        type: 'mcq',
        question: `Manakah pernyataan yang paling tepat mengenai "${label}" (soal ${idx + 1})?`,
        options: [
          `Konsep inti terkait ${label}`,
          'Topik di luar cakupan materi',
          'Definisi yang tidak relevan',
          'Bukan bagian dari hierarki konsep',
        ],
        answer_key: `Konsep inti terkait ${label}`,
        explanation: `Berdasarkan materi simpul "${label}", opsi pertama menjelaskan konsep inti dengan tepat.`,
        difficulty: 'medium',
      };
    });

    return { questions };
  } catch {
    return null;
  }
}

export class MockLlmProvider implements LlmProvider {
  async generate(request: LlmCompletionRequest): Promise<LlmCompletionResponse> {
    const schemaName = request.jsonSchema?.name ?? request.schemaName ?? '';

    let payload: unknown = MOCK_MAP_FIXTURE;
    if (schemaName === 'ai_merge') {
      payload = MOCK_MERGE_FIXTURE;
    } else if (schemaName === 'ai_quiz') {
      payload = buildDynamicMockQuiz(request) ?? MOCK_QUIZ_FIXTURE;
    } else if (schemaName === 'ai_session_title') {
      payload = { title: 'Topik Materi Baru' };
    }

    return {
      text: JSON.stringify(payload),
      tokens_in: 120,
      tokens_out: 180,
      model: request.model || 'mock-llm',
    };
  }
}
