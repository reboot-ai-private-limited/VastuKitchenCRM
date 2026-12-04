import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  DEFAULT_MATRIX,
  type PermissionMatrix,
  type SettingKey,
  type SettingValue,
} from '@vastu/contracts';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import { useMatrix } from '@/shared/access/permissions.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { AiActor } from '../domain/assistant.entities.js';
import {
  ConfirmPendingApprovalUseCase,
  RejectPendingApprovalUseCase,
} from './approvals.usecases.js';
import { CreateConversationUseCase } from './conversations.usecases.js';
import { RunAssistantTurnUseCase } from './orchestrator.usecase.js';
import { ToolRegistry } from './services/toolRegistry.js';
import { FakeAssistantRepository, ScriptedLlmAdapter } from './testing/fakes.js';

const ADMIN_ACTOR: AiActor = { id: '507f1f77bcf86cd799439010', role: 'ADMIN', isLead: true };
const SALES_ACTOR: AiActor = { id: '507f1f77bcf86cd799439011', role: 'SALES', isLead: false };
const HR_ACTOR: AiActor = { id: '507f1f77bcf86cd799439012', role: 'HR', isLead: false };
const DESIGNER_ACTOR: AiActor = { id: '507f1f77bcf86cd799439013', role: 'DESIGNER', isLead: false };

class FakeSettings implements SettingsPublicContract {
  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    if (key === 'ai.enabled') return true as SettingValue<K>;
    return false as SettingValue<K>;
  }
}

describe('ToolRegistry permissions, money redaction & 3-item partial-failure batch', () => {
  it('omits and rejects EDIT tools when caller lacks section access, and strips money fields when hidesMoney=true', async () => {
    const repo = new FakeAssistantRepository();
    const registry = new ToolRegistry(repo);

    registry.register({
      name: 'stocks_adjust',
      description: 'Adjust stock',
      section: 'stocks',
      requiredLevel: 'EDIT',
      riskTier: 'WRITE_STANDARD',
      parameters: { type: 'object', properties: { qty: { type: 'number' } } },
      schema: z.object({ qty: z.number() }).strict(),
      execute: async () => ({ summary: 'Adjusted', data: { ok: true } }),
    });

    registry.register({
      name: 'projects_inspect',
      description: 'Inspect project',
      section: 'projects',
      requiredLevel: 'VIEW',
      riskTier: 'READ',
      parameters: { type: 'object', properties: { id: { type: 'string' } } },
      schema: z.object({ id: z.string() }).strict(),
      execute: async (args) => ({
        summary: `Project ${args.id}`,
        data: { id: args.id, name: 'Sharma Kitchen', orderValue: 450000, paymentStatus: 'PAID' },
      }),
    });

    const salesTools = registry.listToolsForActor(SALES_ACTOR);
    expect(salesTools.map((t) => t.name)).toEqual(['projects_inspect']);

    const denied = await registry.executeCall(
      {
        actor: SALES_ACTOR,
        runId: 'run_1',
        conversationId: 'conv_1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'run_1:0:0',
      },
      { id: 'c1', name: 'stocks_adjust', rawArguments: '{"qty":5}' },
    );
    expect(denied.action.status).toBe('FAILED');
    expect(denied.action.errorCode).toBe('NOT_FOUND');

    const redacted = await registry.executeCall(
      {
        actor: DESIGNER_ACTOR,
        runId: 'run_1',
        conversationId: 'conv_1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'run_1:0:1',
      },
      { id: 'c2', name: 'projects_inspect', rawArguments: '{"id":"P1"}' },
    );
    expect(redacted.action.status).toBe('SUCCEEDED');
    expect(redacted.llmPayload).toEqual({
      ok: true,
      data: { id: 'P1', name: 'Sharma Kitchen' },
    });
  });

  it('isolates a 409 conflict on item 2 in a 3-item batch so items 1 & 3 succeed and run status is PARTIAL', async () => {
    const repo = new FakeAssistantRepository();
    const settings = new FakeSettings();
    const registry = new ToolRegistry(repo);
    const updated: string[] = [];

    registry.register({
      name: 'leads_touch',
      description: 'Touch lead',
      section: 'leads',
      requiredLevel: 'EDIT',
      riskTier: 'WRITE_STANDARD',
      parameters: { type: 'object', properties: { leadId: { type: 'string' } } },
      schema: z.object({ leadId: z.string() }).strict(),
      execute: async (args) => {
        if (args.leadId === 'L2') {
          throw AppError.conflict('Lead L2 is locked by concurrent edit.');
        }
        updated.push(args.leadId);
        return {
          summary: `Updated ${args.leadId}`,
          data: { leadId: args.leadId },
          targetRef: { kind: 'LEAD', id: args.leadId, label: args.leadId },
        };
      },
    });

    const llm = new ScriptedLlmAdapter([
      {
        content: null,
        toolCalls: [
          { id: 'c1', name: 'leads_touch', rawArguments: '{"leadId":"L1"}' },
          { id: 'c2', name: 'leads_touch', rawArguments: '{"leadId":"L2"}' },
          { id: 'c3', name: 'leads_touch', rawArguments: '{"leadId":"L3"}' },
        ],
        usage: { promptTokens: 80, completionTokens: 20 },
      },
      {
        content: JSON.stringify({
          answer: 'L1 and L3 succeeded; L2 had a 409 conflict.',
          citations: [
            { kind: 'LEAD', id: 'L1', label: 'L1' },
            { kind: 'LEAD', id: 'L3', label: 'L3' },
          ],
          needsClarification: false,
        }),
        toolCalls: [],
        usage: { promptTokens: 100, completionTokens: 30 },
      },
    ]);

    const conv = await new CreateConversationUseCase(repo).execute(ADMIN_ACTOR, {});
    const orchestrator = new RunAssistantTurnUseCase(repo, llm, registry, settings);
    const out = await orchestrator.execute({
      actor: ADMIN_ACTOR,
      conversationId: conv.id,
      content: 'Touch L1, L2, L3',
    });

    expect(updated).toEqual(['L1', 'L3']);
    expect(repo.runs.get(out.runId)?.status).toBe('PARTIAL');
    expect(out.response.actionsTaken.map((a) => a.summary)).toEqual(['Updated L1', 'Updated L3']);
    expect(out.response.partialFailures).toHaveLength(1);
    expect(out.response.partialFailures[0]).toMatchObject({
      callId: 'c2',
      status: 'FAILED',
      errorCode: 'CONFLICT',
    });
  });
});

describe('WRITE_APPROVAL freeze, live permission re-check, expiry & idempotency', () => {
  it('freezes args in ai_pending_actions, confirms once idempotently, rejects expired or revoked permissions, and supports reject', async () => {
    let now = new Date('2026-12-04T10:00:00.000Z');
    const repo = new FakeAssistantRepository();
    const settings = new FakeSettings();
    const registry = new ToolRegistry(repo, () => now);
    const executedIds: string[] = [];

    let allowMarkLost = true;

    registry.register({
      name: 'leads_mark_lost',
      description: 'Mark lead LOST',
      section: 'leads',
      requiredLevel: 'EDIT',
      riskTier: 'WRITE_APPROVAL',
      actorGuard: () => allowMarkLost,
      parameters: { type: 'object', properties: { leadId: { type: 'string' } } },
      schema: z.object({ leadId: z.string().min(1) }).strict(),
      preview: (args) => `Mark lead ${args.leadId} as LOST`,
      execute: async (args) => {
        executedIds.push(args.leadId);
        return {
          summary: `Marked ${args.leadId} LOST`,
          data: { leadId: args.leadId, status: 'LOST' },
          targetRef: { kind: 'LEAD', id: args.leadId, label: args.leadId },
        };
      },
    });

    const conv = await new CreateConversationUseCase(repo).execute(ADMIN_ACTOR, {});
    const llm = new ScriptedLlmAdapter([
      {
        content: null,
        toolCalls: [
          { id: 'ca1', name: 'leads_mark_lost', rawArguments: '{"leadId":"L9"}' },
          { id: 'ca2', name: 'leads_mark_lost', rawArguments: '{"leadId":"L10"}' },
          { id: 'ca3', name: 'leads_mark_lost', rawArguments: '{"leadId":"L11"}' },
        ],
        usage: { promptTokens: 50, completionTokens: 20 },
      },
      {
        content: JSON.stringify({
          answer: 'Staged 3 leads for LOST confirmation.',
          citations: [],
          needsClarification: false,
        }),
        toolCalls: [],
        usage: { promptTokens: 60, completionTokens: 20 },
      },
    ]);

    const orchestrator = new RunAssistantTurnUseCase(repo, llm, registry, settings);
    const turn = await orchestrator.execute({
      actor: ADMIN_ACTOR,
      conversationId: conv.id,
      content: 'Mark L9, L10, L11 lost',
    });

    expect(executedIds).toHaveLength(0);
    expect(repo.runs.get(turn.runId)?.status).toBe('AWAITING_APPROVAL');
    expect(turn.response.pendingApprovals).toHaveLength(3);
    const [pa1, pa2, pa3] = turn.response.pendingApprovals;

    const confirmUc = new ConfirmPendingApprovalUseCase(repo, registry, () => now);
    const rejectUc = new RejectPendingApprovalUseCase(repo, () => now);

    // Another user cannot confirm ADMIN_ACTOR's approval (404)
    await expect(confirmUc.execute(HR_ACTOR, pa1!.id)).rejects.toMatchObject({ statusCode: 404 });

    // Confirm pa1 -> executes once; second confirm is idempotent
    const first = await confirmUc.execute(ADMIN_ACTOR, pa1!.id);
    expect(first.alreadyProcessed).toBe(false);
    expect(first.approval.status).toBe('EXECUTED');
    expect(executedIds).toEqual(['L9']);

    const second = await confirmUc.execute(ADMIN_ACTOR, pa1!.id);
    expect(second.alreadyProcessed).toBe(true);
    expect(executedIds).toEqual(['L9']);

    // Reject pa2 -> marks REJECTED without executing
    const rejected = await rejectUc.execute(ADMIN_ACTOR, pa2!.id);
    expect(rejected.approval.status).toBe('REJECTED');
    expect(executedIds).toEqual(['L9']);

    // Revoke live actorGuard / permission -> confirm pa3 fails with 403
    allowMarkLost = false;
    try {
      await expect(confirmUc.execute(ADMIN_ACTOR, pa3!.id)).rejects.toMatchObject({
        statusCode: 403,
      });
    } finally {
      allowMarkLost = true;
      useMatrix(DEFAULT_MATRIX);
    }

    // Tampered frozenArgs rejected with 400
    const paTampered = await repo.createPendingAction({
      runId: turn.runId,
      conversationId: conv.id,
      requestedById: ADMIN_ACTOR.id,
      toolName: 'leads_mark_lost',
      section: 'leads',
      frozenArgs: { leadId: '', unexpectedField: true },
      previewSummary: 'Tampered',
      idempotencyKey: 'tamper_key',
      expiresAt: new Date(now.getTime() + 3600_000),
    });
    await expect(confirmUc.execute(ADMIN_ACTOR, paTampered.id)).rejects.toMatchObject({
      statusCode: 400,
    });

    // Advance clock > 24h -> rejected as expired (409)
    const pa4 = await repo.createPendingAction({
      runId: turn.runId,
      conversationId: conv.id,
      requestedById: ADMIN_ACTOR.id,
      toolName: 'leads_mark_lost',
      section: 'leads',
      frozenArgs: { leadId: 'L12' },
      previewSummary: 'Mark L12 lost',
      idempotencyKey: 'exp_key',
      expiresAt: new Date(now.getTime() + 3600_000),
    });
    now = new Date(now.getTime() + 25 * 3600_000);
    await expect(confirmUc.execute(ADMIN_ACTOR, pa4.id)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect((await repo.findPendingActionById(pa4.id))?.status).toBe('EXPIRED');
  });
});
