import { describe, expect, it } from 'vitest';
import { collectWrongQuestionIds, scoreQuizAttempt } from '../services/quiz-scoring.js';

describe('scoreQuizAttempt', () => {
  it('menghitung skor 100 saat semua jawaban benar', () => {
    const result = scoreQuizAttempt(
      ['q1', 'q2', 'q3'],
      [
        { question_id: 'q1', node_id: 'n1', selected_answer: 'A', is_correct: true },
        { question_id: 'q2', node_id: 'n2', selected_answer: 'B', is_correct: true },
        { question_id: 'q3', node_id: 'n1', selected_answer: 'true', is_correct: true },
      ],
    );
    expect(result).toEqual({
      score: 100,
      answered_count: 3,
      correct_count: 3,
      total_count: 3,
      wrong_node_ids: [],
    });
  });

  it('menghitung skor 0 dan mendaftar wrong_node_ids unik saat semua jawaban salah', () => {
    const result = scoreQuizAttempt(
      ['q1', 'q2', 'q3'],
      [
        { question_id: 'q1', node_id: 'n1', selected_answer: 'A', is_correct: false },
        { question_id: 'q2', node_id: 'n2', selected_answer: 'B', is_correct: false },
        { question_id: 'q3', node_id: 'n1', selected_answer: 'false', is_correct: false },
      ],
    );
    expect(result).toEqual({
      score: 0,
      answered_count: 3,
      correct_count: 0,
      total_count: 3,
      wrong_node_ids: ['n1', 'n2'],
    });
  });

  it('menghitung sebagian dijawab dengan pembulatan skor dan tidak memasukkan soal belum dijawab ke wrong_node_ids', () => {
    // 2 benar dari 3 total (1 belum dijawab, 0 salah) -> Math.round(2/3 * 100) = 67
    const partialCorrect = scoreQuizAttempt(
      ['q1', 'q2', 'q3'],
      [
        { question_id: 'q1', node_id: 'n1', selected_answer: 'A', is_correct: true },
        { question_id: 'q2', node_id: 'n2', selected_answer: 'B', is_correct: true },
      ],
    );
    expect(partialCorrect).toEqual({
      score: 67,
      answered_count: 2,
      correct_count: 2,
      total_count: 3,
      wrong_node_ids: [],
    });

    // 1 benar, 1 salah, 1 belum dijawab -> 33%, hanya node salah masuk wrong_node_ids
    const mixed = scoreQuizAttempt(
      ['q1', 'q2', 'q3'],
      [
        { question_id: 'q1', node_id: 'n1', selected_answer: 'A', is_correct: true },
        { question_id: 'q2', node_id: 'n2', selected_answer: 'B', is_correct: false },
      ],
    );
    expect(mixed).toEqual({
      score: 33,
      answered_count: 2,
      correct_count: 1,
      total_count: 3,
      wrong_node_ids: ['n2'],
    });
  });

  it('mengumpulkan question_id salah secara unik dan mengabaikan yang benar', () => {
    const wrongIds = collectWrongQuestionIds([
      { question_id: 'q1', node_id: 'n1', selected_answer: 'A', is_correct: true },
      { question_id: 'q2', node_id: 'n2', selected_answer: 'B', is_correct: false },
      { question_id: 'q2', node_id: 'n2', selected_answer: 'B', is_correct: false },
      { question_id: 'q3', node_id: 'n3', selected_answer: 'C', is_correct: false },
    ]);
    expect(wrongIds).toEqual(['q2', 'q3']);
  });
});
