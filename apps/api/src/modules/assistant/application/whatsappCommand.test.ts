import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { SettingKey, SettingValue } from '@vastu/contracts';
import type { IdentityPublicContract } from '@/modules/identity/identity.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { WhatsappContract } from '@/modules/whatsapp/whatsapp.public.js';
import {
  ConfirmPendingApprovalUseCase,
  RejectPendingApprovalUseCase,
} from './approvals.usecases.js';
import { RunAssistantTurnUseCase } from './orchestrator.usecase.js';
import { ToolRegistry } from './services/toolRegistry.js';
import { FakeAssistantRepository, ScriptedLlmAdapter } from './testing/fakes.js';
import { HandleWhatsappAdminPromptUseCase } from './whatsappCommand.usecase.js';

const ADMIN_ID = '507f1f77bcf86cd799439011';

class FakeSettings implements SettingsPublicContract {
  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    if (key === 'ai.enabled') return true as SettingValue<K>;
    return false as SettingValue<K>;
  }
}

describe('HandleWhatsappAdminPromptUseCase (automated Admin WhatsApp channel, no prefix)', () => {
  it('carries lead details across WhatsApp turns and creates only after required details arrive', async () => {
    const repo = new FakeAssistantRepository();
    const settings = new FakeSettings();
    const registry = new ToolRegistry(repo);
    const created: Array<{ name: string; phone: string; source: string }> = [];
    registry.register({
      name: 'leads_create',
      description: 'Create lead',
      section: 'leads',
      requiredLevel: 'EDIT',
      riskTier: 'WRITE_STANDARD',
      parameters: { type: 'object', properties: {} },
      schema: z.object({ name: z.string().min(1), phone: z.string().min(10), source: z.string().min(1) }),
      execute: async (args) => {
        created.push(args);
        return { summary: 'Created lead Asha', data: { id: 'lead_1' } };
      },
    });
    const usage = { promptTokens: 1, completionTokens: 1 };
    const llm = new ScriptedLlmAdapter([
      { content: JSON.stringify({ answer: 'What is the name, phone number and lead source?', citations: [], needsClarification: true }), toolCalls: [], usage },
      { content: JSON.stringify({ answer: 'What is the lead source?', citations: [], needsClarification: true }), toolCalls: [], usage },
      { content: null, toolCalls: [{ id: 'create', name: 'leads_create', rawArguments: JSON.stringify({ name: 'Asha', phone: '9876543210', source: 'REFERRAL' }) }], usage },
      { content: JSON.stringify({ answer: 'Created lead Asha.', citations: [], needsClarification: false }), toolCalls: [], usage },
    ]);
    const replies: string[] = [];
    const identity = { findActiveAdminByPhone: async () => ({ id: ADMIN_ID, name: 'Owner', isLead: true }) } as Partial<IdentityPublicContract> as IdentityPublicContract;
    const whatsapp = { sendReply: async (_actor, _id, body) => { replies.push(body.text); return {} as never; } } as Partial<WhatsappContract> as WhatsappContract;
    const handler = new HandleWhatsappAdminPromptUseCase({
      repo, identity, whatsapp,
      runTurn: new RunAssistantTurnUseCase(repo, llm, registry, settings),
      confirmApproval: new ConfirmPendingApprovalUseCase(repo, registry),
      rejectApproval: new RejectPendingApprovalUseCase(repo),
    });
    const event = { conversationId: 'wa_admin', customerPhone: '+919876543210' };
    await handler.execute({ ...event, messageId: 'm1', text: 'Add a lead' });
    await handler.execute({ ...event, messageId: 'm2', text: 'Asha, 9876543210' });
    expect(created).toHaveLength(0);
    await handler.execute({ ...event, messageId: 'm3', text: 'Referral' });
    expect(created).toEqual([{ name: 'Asha', phone: '9876543210', source: 'REFERRAL' }]);
    expect(replies[2]).toContain('Created lead Asha');
    expect(llm.calls[2]?.messages.some((message) => message.content?.includes('Asha, 9876543210'))).toBe(true);
  });
  it('ignores customers, unknown numbers, inactive Admins, and non-Admin staff with zero outbound messages', async () => {
    const repo = new FakeAssistantRepository();
    const settings = new FakeSettings();
    const llm = new ScriptedLlmAdapter([]);
    const registry = new ToolRegistry(repo);
    const outbound: string[] = [];

    const identity = {
      findActiveAdminByPhone: async (phone: string) =>
        phone === '+919876543210' ? { id: ADMIN_ID, name: 'Owner', isLead: true } : null,
    } as Partial<IdentityPublicContract> as IdentityPublicContract;

    const whatsapp = {
      sendReply: async (_actor, _convId, body) => {
        outbound.push(body.text);
        return {} as never;
      },
    } as Partial<WhatsappContract> as WhatsappContract;

    const uc = new HandleWhatsappAdminPromptUseCase({
      repo,
      identity,
      whatsapp,
      runTurn: new RunAssistantTurnUseCase(repo, llm, registry, settings),
      confirmApproval: new ConfirmPendingApprovalUseCase(repo, registry),
      rejectApproval: new RejectPendingApprovalUseCase(repo),
    });

    for (const nonAdminPhone of ['+919000000001', '+919811111111', null]) {
      const res = await uc.execute({
        conversationId: 'wa_cust',
        messageId: 'm_cust',
        customerPhone: nonAdminPhone,
        text: "Today's summary",
      });
      expect(res.handled).toBe(false);
    }

    expect(outbound).toHaveLength(0);
    expect(llm.calls).toHaveLength(0);
  });

  it('automatically runs plain-text prompts from an active ADMIN phone and handles APPROVE, CANCEL, and NEW CHAT', async () => {
    const repo = new FakeAssistantRepository();
    const settings = new FakeSettings();
    const registry = new ToolRegistry(repo);
    const lostExecuted: string[] = [];

    registry.register({
      name: 'leads_mark_lost',
      description: 'Mark lead LOST',
      section: 'leads',
      requiredLevel: 'EDIT',
      riskTier: 'WRITE_APPROVAL',
      parameters: { type: 'object', properties: { leadId: { type: 'string' } } },
      schema: z.object({ leadId: z.string().min(1) }).strict(),
      preview: (args) => `Mark lead ${args.leadId} as LOST`,
      execute: async (args) => {
        lostExecuted.push(args.leadId);
        return { summary: `Marked ${args.leadId} LOST`, data: { ok: true } };
      },
    });

    const llm = new ScriptedLlmAdapter([
      // 1st prompt: stages WRITE_APPROVAL
      {
        content: null,
        toolCalls: [{ id: 'tc1', name: 'leads_mark_lost', rawArguments: '{"leadId":"lead_77"}' }],
        usage: { promptTokens: 40, completionTokens: 15 },
      },
      {
        content: JSON.stringify({
          answer: 'Prepared to mark lead_77 as LOST.',
          citations: [],
          needsClarification: false,
        }),
        toolCalls: [],
        usage: { promptTokens: 50, completionTokens: 20 },
      },
      // 2nd prompt (after APPROVE): stages another approval that we will CANCEL
      {
        content: null,
        toolCalls: [{ id: 'tc2', name: 'leads_mark_lost', rawArguments: '{"leadId":"lead_88"}' }],
        usage: { promptTokens: 40, completionTokens: 15 },
      },
      {
        content: JSON.stringify({
          answer: 'Prepared to mark lead_88 as LOST.',
          citations: [],
          needsClarification: false,
        }),
        toolCalls: [],
        usage: { promptTokens: 50, completionTokens: 20 },
      },
    ]);

    const outbound: Array<{ text: string; clientRequestId: string }> = [];
    const identity = {
      findActiveAdminByPhone: async (phone: string) =>
        phone === '+919876543210' ? { id: ADMIN_ID, name: 'Owner', isLead: true } : null,
    } as Partial<IdentityPublicContract> as IdentityPublicContract;

    const whatsapp = {
      sendReply: async (_actor, _convId, body) => {
        outbound.push({ text: body.text, clientRequestId: body.clientRequestId });
        return {} as never;
      },
    } as Partial<WhatsappContract> as WhatsappContract;

    const uc = new HandleWhatsappAdminPromptUseCase({
      repo,
      identity,
      whatsapp,
      runTurn: new RunAssistantTurnUseCase(repo, llm, registry, settings),
      confirmApproval: new ConfirmPendingApprovalUseCase(repo, registry),
      rejectApproval: new RejectPendingApprovalUseCase(repo),
    });

    // 1. Plain English prompt (no /ai prefix!) from Admin phone -> stages approval & prompts APPROVE/CANCEL
    const p1 = await uc.execute({
      conversationId: 'wa_admin',
      messageId: 'm_101',
      customerPhone: '+919876543210',
      text: 'Mark lead_77 as lost',
    });
    expect(p1.handled).toBe(true);
    expect(lostExecuted).toHaveLength(0);
    expect(outbound[0]?.text).toContain('APPROVE');

    // 2. Admin replies "APPROVE" -> executes lead_77 LOST!
    const p2 = await uc.execute({
      conversationId: 'wa_admin',
      messageId: 'm_102',
      customerPhone: '+919876543210',
      text: 'APPROVE',
    });
    expect(p2.handled).toBe(true);
    expect(lostExecuted).toEqual(['lead_77']);
    expect(outbound[1]?.text).toContain('Marked lead_77 LOST');

    // 3. Admin stages lead_88 then replies "CANCEL" -> rejected without executing!
    await uc.execute({
      conversationId: 'wa_admin',
      messageId: 'm_103',
      customerPhone: '+919876543210',
      text: 'Mark lead_88 as lost',
    });
    await uc.execute({
      conversationId: 'wa_admin',
      messageId: 'm_104',
      customerPhone: '+919876543210',
      text: 'CANCEL',
    });
    expect(lostExecuted).toEqual(['lead_77']);
    expect(outbound[3]?.text).toContain('Cancelled');

    // 4. Admin sends "NEW CHAT" -> archives previous WhatsApp thread and starts a fresh one
    await uc.execute({
      conversationId: 'wa_admin',
      messageId: 'm_105',
      customerPhone: '+919876543210',
      text: 'NEW CHAT',
    });
    const threads = await repo.listConversationsForUser(ADMIN_ID);
    expect(threads).toHaveLength(2);
    expect(outbound[4]?.text).toContain('Started a new chat');
  });
});
