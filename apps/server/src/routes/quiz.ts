import { generateQuizRequestSchema } from '@nodus/shared';
import { Hono } from 'hono';
import type { QuotaPolicy } from '../adapters/types.js';
import type { DatabaseContext } from '../db/index.js';
import type { LlmService } from '../llm/client.js';
import type { AppVariables } from '../middleware/auth.js';
import { generateQuizForSession, QuizGenerationError } from '../services/generate-quiz.js';

export interface QuizRouterDeps {
  db: DatabaseContext;
  llm: LlmService;
  quota: QuotaPolicy;
}

export function createQuizRouter({ db, llm, quota }: QuizRouterDeps) {
  const router = new Hono<{ Variables: AppVariables }>();

  router.post('/sessions/:sessionId/generate-quiz', async (c) => {
    const raw: unknown = await c.req.json().catch(() => ({}));
    const parsed = generateQuizRequestSchema.safeParse(raw);
    if (!parsed.success) {
      return c.json(
        { error: parsed.error.issues[0]?.message ?? 'Parameter kuis tidak valid' },
        400,
      );
    }

    const { userId } = c.get('auth');
    const quotaResult = await quota.checkAndConsume(userId, 'quiz');
    if (!quotaResult.allowed) {
      return c.json({ error: quotaResult.reason ?? 'Kuota harian pembuatan kuis habis' }, 429);
    }

    try {
      const result = await generateQuizForSession({
        userId,
        sessionId: c.req.param('sessionId'),
        db: db.db,
        llm,
        request: parsed.data,
      });
      return c.json(result, 201);
    } catch (err) {
      if (err instanceof QuizGenerationError) {
        return c.json({ error: err.message }, err.statusCode);
      }
      throw err;
    }
  });

  return router;
}
