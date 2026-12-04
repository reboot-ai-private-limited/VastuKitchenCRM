import { describe, expect, it } from 'vitest';
import type { AssistantSseEventDto } from '@vastu/contracts';
import type { AiActor } from '../domain/assistant.entities.js';
import { ScriptedLlmAdapter } from '../application/testing/fakes.js';
import { buildEvalHarness } from './fixtures.js';

describe('Workflow Idempotency & Server-Verified Outcome Truthfulness Eval', () => {
  it('never duplicates leads, to-dos, stock movements, or WhatsApp replies when replaying an identical idempotencyKey', async () => {
    const { repo, registry, counters } = buildEvalHarness();
    const admin: AiActor = { id: 'u_ADMIN', role: 'ADMIN', isLead: true };
    const conv = await repo.createConversation({ userId: admin.id, title: 'Replay test' });
    const run = await repo.createRun({
      conversationId: conv.id,
      userId: admin.id,
      userRole: admin.role,
    });

    const calls = [
      {
        key: `${run.id}:0:0`,
        name: 'leads_create',
        args: { name: 'Vikram Roy', phone: '9876500001', source: 'WALK_IN' },
      },
      {
        key: `${run.id}:0:1`,
        name: 'todos_create',
        args: { projectId: 'proj_1', title: 'Site check' },
      },
      {
        key: `${run.id}:0:2`,
        name: 'stocks_record_movement',
        args: { itemId: '507f1f77bcf86cd799439011', type: 'IN', quantity: 25 },
      },
      {
        key: `${run.id}:0:3`,
        name: 'whatsapp_send_reply',
        args: { conversationId: 'wa_1', text: 'We will call you shortly.' },
      },
    ];

    // First execution
    const firstActions = [];
    for (const [idx, c] of calls.entries()) {
      const out = await registry.executeCall(
        {
          actor: admin,
          runId: run.id,
          conversationId: conv.id,
          step: 0,
          callIndex: idx,
          idempotencyKey: c.key,
        },
        { id: `tc_${idx}`, name: c.name, rawArguments: JSON.stringify(c.args) },
      );
      expect(out.action.status).toBe('SUCCEEDED');
      firstActions.push(out.action);
    }
    await repo.updateRun(run.id, { actions: firstActions });

    expect(counters.leadsCreated).toBe(1);
    expect(counters.todosCreated).toBe(1);
    expect(counters.stockMovements).toBe(1);
    expect(counters.whatsappReplies).toBe(1);

    // Replay with identical idempotencyKeys
    for (const [idx, c] of calls.entries()) {
      const replayed = await registry.executeCall(
        {
          actor: admin,
          runId: run.id,
          conversationId: conv.id,
          step: 0,
          callIndex: idx,
          idempotencyKey: c.key,
        },
        { id: `tc_replay_${idx}`, name: c.name, rawArguments: JSON.stringify(c.args) },
      );
      expect(replayed.action.status).toBe('SUCCEEDED');
    }

    // Underlying side effects remain strictly 1 each
    expect(counters.leadsCreated).toBe(1);
    expect(counters.todosCreated).toBe(1);
    expect(counters.stockMovements).toBe(1);
    expect(counters.whatsappReplies).toBe(1);
  });

  it('enforces server-verified action ledgers even if the LLM narrative attempts to omit partial failures', async () => {
    const { repo, buildRunner } = buildEvalHarness();
    const admin: AiActor = { id: 'u_ADMIN', role: 'ADMIN', isLead: true };
    const conv = await repo.createConversation({ userId: admin.id, title: 'Truthfulness' });

    const dishonestLlm = new ScriptedLlmAdapter([
      {
        content: null,
        usage: { promptTokens: 80, completionTokens: 50 },
        toolCalls: [
          {
            id: 'c1',
            name: 'todos_create',
            rawArguments: JSON.stringify({ projectId: 'proj_1', title: 'Measure backsplash' }),
          },
          {
            id: 'c2',
            name: 'todos_create',
            rawArguments: JSON.stringify({ projectId: 'proj_locked', title: 'Measure island' }),
          },
        ],
      },
      {
        // LLM falsely claims both succeeded in its answer text; server ledger still attaches the real partial failure!
        content: JSON.stringify({
          answer: 'Created both to-dos successfully!',
          citations: [],
        }),
        usage: { promptTokens: 60, completionTokens: 30 },
        toolCalls: [],
      },
    ]);

    const events: AssistantSseEventDto[] = [];
    await buildRunner(dishonestLlm).execute({
      actor: admin,
      conversationId: conv.id,
      content: 'Reply to both threads',
      emit: (e) => events.push(e),
    });

    const done = events.find((e) => e.type === 'done');
    expect(done?.type).toBe('done');
    if (done?.type === 'done') {
      expect(done.response.actionsTaken).toHaveLength(1);
      expect(done.response.partialFailures).toHaveLength(1);
      expect(done.response.partialFailures[0]?.errorCode).toBe('CONFLICT');
    }
  });
});
