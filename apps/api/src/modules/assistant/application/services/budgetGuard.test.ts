import { describe, expect, it } from 'vitest';
import type { SettingKey, SettingValue } from '@vastu/contracts';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { AiActor } from '../../domain/assistant.entities.js';
import type { ToolExecutorPort } from '../../domain/tool.types.js';
import { RunAssistantTurnUseCase } from '../orchestrator.usecase.js';
import { FakeAssistantRepository, ScriptedLlmAdapter } from '../testing/fakes.js';
import { GetAssistantStatusUseCase } from '../usecases/getAssistantStatus.usecase.js';
import { DailyTokenBudgetGuard } from './budgetGuard.js';

const ADMIN_ACTOR: AiActor = { id: '507f1f77bcf86cd799439011', role: 'ADMIN', isLead: true };
const STOCKS_ACTOR: AiActor = { id: '507f1f77bcf86cd799439012', role: 'FACTORY', isLead: false };

class ToggleSettings implements SettingsPublicContract {
  enabled = true;
  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    if (key === 'ai.enabled') return this.enabled as SettingValue<K>;
    return false as SettingValue<K>;
  }
}

const noopTools: ToolExecutorPort = {
  listToolsForActor: () => [],
  executeCall: async () => {
    throw new Error('unused');
  },
};

describe('DailyTokenBudgetGuard, Kill-Switch & Role Quick-Prompts', () => {
  it('blocks new runs with 429 RATE_LIMITED when AI_DAILY_TOKEN_BUDGET is exceeded and 503 when ai.enabled=false without corrupting conversation history', async () => {
    const repo = new FakeAssistantRepository();
    const settings = new ToggleSettings();
    let dailyLimit = 1000;
    const guard = new DailyTokenBudgetGuard(repo, () => dailyLimit);

    const llm = new ScriptedLlmAdapter([
      {
        content: JSON.stringify({ answer: 'First turn complete.', citations: [] }),
        usage: { promptTokens: 650, completionTokens: 400 },
        toolCalls: [],
      },
    ]);

    const runner = new RunAssistantTurnUseCase(repo, llm, noopTools, settings, guard);
    const conv = await repo.createConversation({ userId: ADMIN_ACTOR.id, title: 'Budget check' });

    // Turn 1 uses 1,050 tokens (allowed because prior total was 0 < 1000)
    await runner.execute({
      actor: ADMIN_ACTOR,
      conversationId: conv.id,
      content: 'Summarize today',
    });
    expect(await repo.listMessages(conv.id)).toHaveLength(2);

    // Turn 2 is blocked by DailyTokenBudgetGuard (1050 >= 1000) with 429 RATE_LIMITED, leaving message count at 2
    await expect(
      runner.execute({
        actor: ADMIN_ACTOR,
        conversationId: conv.id,
        content: 'Run another expensive turn',
      }),
    ).rejects.toMatchObject({ statusCode: 429, code: 'RATE_LIMITED' });
    expect(await repo.listMessages(conv.id)).toHaveLength(2);

    // Raising budget, then toggling ai.enabled = false blocks cleanly with 503 SERVICE_UNAVAILABLE, leaving message count at 2
    dailyLimit = 50_000;
    settings.enabled = false;
    await expect(
      runner.execute({
        actor: ADMIN_ACTOR,
        conversationId: conv.id,
        content: 'Try while disabled',
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: 'SERVICE_UNAVAILABLE' });
    expect(await repo.listMessages(conv.id)).toHaveLength(2);
  });

  it('filters quickPrompts strictly to sections the caller role can VIEW', async () => {
    const settings = new ToggleSettings();
    const statusUc = new GetAssistantStatusUseCase(settings, new ScriptedLlmAdapter([]));

    const adminStatus = await statusUc.execute(ADMIN_ACTOR);
    expect(adminStatus.quickPrompts.length).toBeGreaterThanOrEqual(5);

    const factoryStatus = await statusUc.execute(STOCKS_ACTOR);
    // FACTORY cannot view dashboard, whatsapp or stocks; it can open the leads it is on
    expect(factoryStatus.quickPrompts.map((p) => p.section)).toEqual([
      'leads',
      'complaints',
      'attendance',
    ]);
  });
});
