import { AppError } from '@/shared/errors/AppError.js';
import type { AssistantRepositoryPort } from '../../domain/assistant.repository.port.js';

function startOfUtcDay(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export class DailyTokenBudgetGuard {
  constructor(
    private readonly repo: AssistantRepositoryPort,
    private readonly getDailyBudget: () => number,
    private readonly nowFn: () => Date = () => new Date(),
  ) {}

  async assertWithinBudget(): Promise<void> {
    const limit = this.getDailyBudget();
    if (limit <= 0) return;
    const usedToday = await this.repo.sumTokensSince(startOfUtcDay(this.nowFn()));
    if (usedToday >= limit) {
      throw new AppError({
        statusCode: 429,
        code: 'RATE_LIMITED',
        message:
          'Daily Vaastu Agent token budget reached. Please try again tomorrow or ask an Admin to raise AI_DAILY_TOKEN_BUDGET.',
      });
    }
  }
}
