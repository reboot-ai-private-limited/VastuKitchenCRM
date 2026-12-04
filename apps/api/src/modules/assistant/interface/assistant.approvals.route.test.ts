import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { SettingKey, SettingValue } from '@vastu/contracts';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import { errorHandler } from '@/shared/http/error-handler.js';
import { signAccessToken } from '@/shared/http/jwt.util.js';
import {
  ConfirmPendingApprovalUseCase,
  RejectPendingApprovalUseCase,
} from '../application/approvals.usecases.js';
import { CreateConversationUseCase } from '../application/conversations.usecases.js';
import { ToolRegistry } from '../application/services/toolRegistry.js';
import { FakeAssistantRepository, ScriptedLlmAdapter } from '../application/testing/fakes.js';
import { GetAssistantStatusUseCase } from '../application/usecases/getAssistantStatus.usecase.js';
import {
  makeConfirmApprovalController,
  makeGetAssistantStatusController,
  makeRejectApprovalController,
} from './assistant.controller.js';
import { buildAssistantRouter } from './assistant.route.js';

const SALES_ID = '507f1f77bcf86cd799439011';
const HR_ID = '507f1f77bcf86cd799439012';

class FakeSettings implements SettingsPublicContract {
  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    if (key === 'ai.enabled') return true as SettingValue<K>;
    return false as SettingValue<K>;
  }
}

describe('POST /api/assistant/approvals/:id/confirm & /reject', () => {
  let base = '';
  let server: ReturnType<ReturnType<typeof express>['listen']>;
  let repo: FakeAssistantRepository;
  const executed: string[] = [];

  beforeAll(async () => {
    repo = new FakeAssistantRepository();
    const registry = new ToolRegistry(repo);
    registry.register({
      name: 'leads_mark_lost',
      description: 'Mark lead LOST',
      section: 'leads',
      requiredLevel: 'EDIT',
      riskTier: 'WRITE_APPROVAL',
      parameters: { type: 'object', properties: { leadId: { type: 'string' } } },
      schema: z.object({ leadId: z.string().min(1) }).strict(),
      execute: async (args) => {
        executed.push(args.leadId);
        return { summary: `Marked ${args.leadId} LOST`, data: { leadId: args.leadId } };
      },
    });

    const settings = new FakeSettings();
    const llm = new ScriptedLlmAdapter([]);
    const app = express();
    app.use(express.json());
    app.use(
      '/api/assistant',
      buildAssistantRouter({
        status: makeGetAssistantStatusController(new GetAssistantStatusUseCase(settings, llm)),
        confirmApproval: makeConfirmApprovalController(
          new ConfirmPendingApprovalUseCase(repo, registry),
        ),
        rejectApproval: makeRejectApprovalController(new RejectPendingApprovalUseCase(repo)),
      }),
    );
    app.use(errorHandler);

    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve())),
    );
  });

  it('confirms and rejects approvals over HTTP with user isolation', async () => {
    const conv = await new CreateConversationUseCase(repo).execute(
      { id: SALES_ID, role: 'SALES', isLead: false },
      {},
    );
    const run = await repo.createRun({
      conversationId: conv.id,
      userId: SALES_ID,
      userRole: 'SALES',
    });

    const paConfirm = await repo.createPendingAction({
      runId: run.id,
      conversationId: conv.id,
      requestedById: SALES_ID,
      toolName: 'leads_mark_lost',
      section: 'leads',
      frozenArgs: { leadId: 'L50' },
      previewSummary: 'Mark L50 lost',
      idempotencyKey: 'http_k1',
      expiresAt: new Date(Date.now() + 3600_000),
    });

    const paReject = await repo.createPendingAction({
      runId: run.id,
      conversationId: conv.id,
      requestedById: SALES_ID,
      toolName: 'leads_mark_lost',
      section: 'leads',
      frozenArgs: { leadId: 'L51' },
      previewSummary: 'Mark L51 lost',
      idempotencyKey: 'http_k2',
      expiresAt: new Date(Date.now() + 3600_000),
    });

    const adminAToken = signAccessToken(SALES_ID, 'ADMIN', true);
    const adminBToken = signAccessToken(HR_ID, 'ADMIN', false);
    const hrToken = signAccessToken(HR_ID, 'HR', false);

    // Non-Admin gets 403
    const nonAdmin = await fetch(`${base}/api/assistant/approvals/${paConfirm.id}/confirm`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${hrToken}` },
    });
    expect(nonAdmin.status).toBe(403);

    // Another Admin gets 404 on Admin A's approval
    const wrong = await fetch(`${base}/api/assistant/approvals/${paConfirm.id}/confirm`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminBToken}` },
    });
    expect(wrong.status).toBe(404);

    // Admin A confirms paConfirm
    const okConfirm = await fetch(`${base}/api/assistant/approvals/${paConfirm.id}/confirm`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminAToken}` },
    });
    expect(okConfirm.status).toBe(200);
    expect(executed).toEqual(['L50']);

    // Admin A rejects paReject
    const okReject = await fetch(`${base}/api/assistant/approvals/${paReject.id}/reject`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminAToken}` },
    });
    expect(okReject.status).toBe(200);
    expect(executed).toEqual(['L50']);
  });
});
