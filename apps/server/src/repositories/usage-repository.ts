import type { AppDatabase } from '../db/index.js';
import { usageLog } from '../db/schema.js';

export interface LogUsageInput {
  id: string;
  action: string;
  tokens_in: number;
  tokens_out: number;
}

export async function logUsage(
  userId: string,
  db: AppDatabase,
  input: LogUsageInput,
): Promise<void> {
  await db.insert(usageLog).values({
    id: input.id,
    user_id: userId,
    action: input.action,
    tokens_in: input.tokens_in,
    tokens_out: input.tokens_out,
  });
}
