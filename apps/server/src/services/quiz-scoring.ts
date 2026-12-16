import type { AttemptAnswer } from '@nodus/shared';

export interface QuizScoreSummary {
  score: number;
  answered_count: number;
  correct_count: number;
  total_count: number;
  wrong_node_ids: string[];
}

/**
 * Menghitung skor kuis secara murni dari jawaban yang tercatat di server:
 * - Soal belum dijawab tidak masuk `wrong_node_ids` dan tidak menambah `answered_count`.
 * - `score` dibulatkan ke bilangan bulat 0..100 terhadap `total_count`.
 */
export function scoreQuizAttempt(
  questionIds: readonly string[],
  recordedAnswers: readonly AttemptAnswer[],
): QuizScoreSummary {
  const questionIdSet = new Set(questionIds);
  const answerByQuestionId = new Map<string, AttemptAnswer>();

  for (const ans of recordedAnswers) {
    if (questionIdSet.has(ans.question_id) && !answerByQuestionId.has(ans.question_id)) {
      answerByQuestionId.set(ans.question_id, ans);
    }
  }

  let correctCount = 0;
  const wrongNodeSet = new Set<string>();

  for (const qId of questionIds) {
    const ans = answerByQuestionId.get(qId);
    if (!ans) {
      continue;
    }
    if (ans.is_correct) {
      correctCount += 1;
    } else {
      wrongNodeSet.add(ans.node_id);
    }
  }

  const totalCount = questionIds.length;
  const answeredCount = answerByQuestionId.size;
  const score = totalCount > 0 ? Math.round((correctCount / totalCount) * 100) : 0;

  return {
    score,
    answered_count: answeredCount,
    correct_count: correctCount,
    total_count: totalCount,
    wrong_node_ids: [...wrongNodeSet],
  };
}
