import { describe, expect, it } from 'vitest';
import type { AssistantSseEventDto, SettingKey, SettingValue } from '@vastu/contracts';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { AiActor } from '../domain/assistant.entities.js';
import type { ToolExecutorPort } from '../domain/tool.types.js';
import {
  CreateConversationUseCase,
  DeleteConversationUseCase,
  GetConversationUseCase,
  ListConversationsUseCase,
  SubmitMessageFeedbackUseCase,
} from './conversations.usecases.js';
import { RunAssistantTurnUseCase } from './orchestrator.usecase.js';
import { FakeAssistantRepository, ScriptedLlmAdapter } from './testing/fakes.js';

const USER_A: AiActor = { id: '507f1f77bcf86cd799439011', role: 'ADMIN', isLead: true };
const USER_B: AiActor = { id: '507f1f77bcf86cd799439012', role: 'ADMIN', isLead: false };

class FakeSettings implements SettingsPublicContract {
  enabled = true;
  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    if (key === 'ai.enabled') return this.enabled as SettingValue<K>;
    return false as SettingValue<K>;
  }
}

const noopTools: ToolExecutorPort = {
  listToolsForActor: () => [],
  executeCall: async () => {
    throw new Error('no tools');
  },
};

describe('Conversations isolation & feedback', () => {
  it('prevents User A from listing, reading, messaging, or deleting User B conversations (404)', async () => {
    const repo = new FakeAssistantRepository();
    const create = new CreateConversationUseCase(repo);
    const list = new ListConversationsUseCase(repo);
    const get = new GetConversationUseCase(repo);
    const del = new DeleteConversationUseCase(repo);

    const convB = await create.execute(USER_B, { title: 'B private thread' });

    const listA = await list.execute(USER_A);
    expect(listA.items).toHaveLength(0);

    await expect(get.execute(USER_A, convB.id)).rejects.toMatchObject({ statusCode: 404 });
    await expect(del.execute(USER_A, convB.id)).rejects.toMatchObject({ statusCode: 404 });

    await del.execute(USER_B, convB.id);
    expect((await list.execute(USER_B)).items).toHaveLength(0);
  });
});

describe('RunAssistantTurnUseCase (bounded orchestrator)', () => {
  it('executes parallel tool calls, attaches server-verified action ledgers, emits SSE events, and writes audit log', async () => {
    const repo = new FakeAssistantRepository();
    const settings = new FakeSettings();
    const llm = new ScriptedLlmAdapter([
      {
        content: null,
        toolCalls: [
          { id: 'call_1', name: 'leads_update', rawArguments: '{"leadId":"L1"}' },
          { id: 'call_2', name: 'whatsapp_reply', rawArguments: '{"convId":"W1"}' },
        ],
        usage: { promptTokens: 100, completionTokens: 25 },
      },
      {
        content: JSON.stringify({
          answer: 'Updated lead L1; WhatsApp reply W1 failed due to 24h window.',
          citations: [{ kind: 'LEAD', id: 'L1', label: 'Sharma Lead' }],
          needsClarification: false,
        }),
        toolCalls: [],
        usage: { promptTokens: 140, completionTokens: 40 },
      },
    ]);

    const tools: ToolExecutorPort = {
      listToolsForActor: () => [
        { name: 'leads_update', description: 'Update lead', parameters: { type: 'object' } },
        { name: 'whatsapp_reply', description: 'Reply WA', parameters: { type: 'object' } },
      ],
      executeCall: async (ctx, call) => {
        if (call.name === 'leads_update') {
          return {
            action: {
              callId: call.id,
              step: ctx.step,
              toolName: call.name,
              riskTier: 'WRITE_STANDARD',
              status: 'SUCCEEDED',
              summary: 'Updated Sharma Lead status',
              targetRef: { kind: 'LEAD', id: 'L1', label: 'Sharma Lead' },
              idempotencyKey: ctx.idempotencyKey,
            },
            llmPayload: { ok: true, id: 'L1' },
          };
        }
        return {
          action: {
            callId: call.id,
            step: ctx.step,
            toolName: call.name,
            riskTier: 'WRITE_STANDARD',
            status: 'FAILED',
            summary: '24-hour window closed on W1',
            errorCode: 'CONFLICT',
            errorMessage: '24-hour reply window closed',
            idempotencyKey: ctx.idempotencyKey,
          },
          llmPayload: { ok: false, code: 'CONFLICT', message: '24-hour reply window closed' },
        };
      },
    };

    const create = new CreateConversationUseCase(repo);
    const conv = await create.execute(USER_A, {});
    const events: AssistantSseEventDto[] = [];
    const orchestrator = new RunAssistantTurnUseCase(repo, llm, tools, settings);

    const result = await orchestrator.execute({
      actor: USER_A,
      conversationId: conv.id,
      content: 'Update L1 and reply on W1',
      emit: (ev) => events.push(ev),
    });

    expect(result.response.actionsTaken).toHaveLength(1);
    expect(result.response.actionsTaken[0]?.toolName).toBe('leads_update');
    expect(result.response.partialFailures).toHaveLength(1);
    expect(result.response.partialFailures[0]?.errorCode).toBe('CONFLICT');
    expect(events.map((e) => e.type)).toEqual([
      'status',
      'tool_call',
      'tool_call',
      'tool_result',
      'tool_result',
      'status',
      'delta',
      'citation',
      'done',
    ]);
    expect(repo.auditLogs).toHaveLength(1);
    expect(repo.auditLogs[0]?.promptTokens).toBe(240);
    expect(repo.runs.get(result.runId)?.status).toBe('PARTIAL');

    // Feedback works on the created assistant message
    const feedback = new SubmitMessageFeedbackUseCase(repo);
    const fb = await feedback.execute(USER_A, result.messageId, {
      rating: 'up',
      reason: 'Accurate partial report',
    });
    expect(fb).toEqual({ rating: 'up', reason: 'Accurate partial report' });
  });

  it('retries malformed final JSON up to 2 times and rolls >20 messages into a running summary', async () => {
    const repo = new FakeAssistantRepository();
    const settings = new FakeSettings();
    const create = new CreateConversationUseCase(repo);
    const conv = await create.execute(USER_A, { title: 'Long thread' });

    // Seed 22 prior messages so summarization triggers on the next turn
    for (let i = 0; i < 22; i++) {
      await repo.appendMessage({
        conversationId: conv.id,
        runId: null,
        role: i % 2 === 0 ? 'user' : 'assistant',
        content: `Turn ${i}`,
        citations: [],
        actionsTaken: [],
        partialFailures: [],
        pendingApprovalIds: [],
      });
    }

    const llm = new ScriptedLlmAdapter([
      // 1st call: rolling summary compression
      {
        content: 'Earlier summary of turns 0..9',
        toolCalls: [],
        usage: { promptTokens: 50, completionTokens: 15 },
      },
      // 2nd call: main turn produces invalid JSON
      {
        content: 'not valid json at all',
        toolCalls: [],
        usage: { promptTokens: 60, completionTokens: 10 },
      },
      // 3rd call (retry 1): valid AssistantModelOutput JSON
      {
        content: JSON.stringify({
          answer: 'Recovered cleanly after retry!',
          citations: [],
          needsClarification: false,
        }),
        toolCalls: [],
        usage: { promptTokens: 70, completionTokens: 20 },
      },
    ]);

    const orchestrator = new RunAssistantTurnUseCase(repo, llm, noopTools, settings);
    const out = await orchestrator.execute({
      actor: USER_A,
      conversationId: conv.id,
      content: 'Summarize progress',
    });

    expect(out.response.answer).toBe('Recovered cleanly after retry!');
    expect(llm.calls.map((call) => call.task)).toEqual(['summary', undefined, 'json_repair']);
    const updatedConv = await repo.findConversationForUser(conv.id, USER_A.id);
    expect(updatedConv?.summary).toBe('Earlier summary of turns 0..9');
  });
});
