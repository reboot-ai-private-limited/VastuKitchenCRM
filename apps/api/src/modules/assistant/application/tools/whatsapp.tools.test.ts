import { describe, expect, it } from 'vitest';
import type {
  CustomerDto,
  LeadDto,
  SettingKey,
  SettingValue,
  WhatsappConversationDto,
  WhatsappMessageDto,
} from '@vastu/contracts';
import type { CustomersPublicContract } from '@/modules/customers/customers.public.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { WhatsappContract } from '@/modules/whatsapp/whatsapp.public.js';
import { AppError } from '@/shared/errors/AppError.js';
import type { AiActor } from '../../domain/assistant.entities.js';
import { CreateConversationUseCase } from '../conversations.usecases.js';
import { RunAssistantTurnUseCase } from '../orchestrator.usecase.js';
import { ToolRegistry } from '../services/toolRegistry.js';
import { FakeAssistantRepository, ScriptedLlmAdapter } from '../testing/fakes.js';
import { registerLeadsAndCustomersTools } from './leads-customers.tools.js';
import { registerWhatsappTools } from './whatsapp.tools.js';

const ADMIN: AiActor = { id: 'u_admin', role: 'ADMIN', isLead: true };
const SALES_A: AiActor = { id: 'u_sales_a', role: 'SALES', isLead: false };
const SALES_B: AiActor = { id: 'u_sales_b', role: 'SALES', isLead: false };

class FakeSettings implements SettingsPublicContract {
  requireWhatsappApproval = false;
  async get<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
    if (key === 'ai.enabled') return true as SettingValue<K>;
    if (key === 'ai.requireWhatsappApproval') {
      return this.requireWhatsappApproval as SettingValue<K>;
    }
    return false as SettingValue<K>;
  }
}

function makeConv(over: Partial<WhatsappConversationDto>): WhatsappConversationDto {
  return {
    id: 'wa_1',
    businessPhoneNumberId: 'num_1',
    customerAddress: '919876543210',
    customerPhone: '+919876543210',
    customerName: 'Anita Sharma',
    lastMessageText: 'Can we schedule measurement tomorrow?',
    lastMessageType: 'text',
    lastMessageDirection: 'INBOUND',
    lastMessageStatus: 'delivered',
    lastMessageAt: '2026-12-03T15:00:00.000Z',
    lastInboundAt: '2026-12-03T15:00:00.000Z',
    replyEligible: true,
    replyWindowExpiresAt: '2026-12-04T15:00:00.000Z',
    status: 'OPEN',
    unreadCount: 1,
    contactMatchStatus: 'MATCHED',
    leadId: 'lead_anita',
    leadName: null,
    phoneLabel: null,
    ownerId: null,
    ownerName: null,
    canAssign: false,
    createdAt: '2026-12-03T15:00:00.000Z',
    updatedAt: '2026-12-03T15:00:00.000Z',
    ...over,
  };
}

describe('WhatsApp Inbox tools & Flagship E2E Triage Workflow', () => {
  it('blocks unassigned salesperson with 404 and stages approval when ai.requireWhatsappApproval=true', async () => {
    const repo = new FakeAssistantRepository();
    const settings = new FakeSettings();
    const registry = new ToolRegistry(repo);

    const fakeWhatsapp = {
      getMessages: async (actor, convId) => {
        if (actor.id !== SALES_A.id && actor.role !== 'ADMIN') {
          throw AppError.notFound('Conversation not found.');
        }
        return {
          items: [
            {
              id: 'm1',
              conversationId: convId,
              direction: 'INBOUND',
              type: 'text',
              text: 'Hi',
              status: 'delivered',
              providerMessageId: null,
              wamid: null,
              senderUserId: null,
              clientRequestId: null,
              errorCode: null,
              errorMessage: null,
              mediaAvailable: false,
              mediaMimeType: null,
              mediaFilename: null,
              templateName: null,
              timestamp: '2026-12-03T15:00:00.000Z',
              createdAt: '2026-12-03T15:00:00.000Z',
            } satisfies WhatsappMessageDto,
          ],
          total: 1,
        };
      },
      sendReply: async (actor) => {
        if (actor.id !== SALES_A.id && actor.role !== 'ADMIN') {
          throw AppError.notFound('Conversation not found.');
        }
        throw new Error('should not execute while approval required');
      },
    } as Partial<WhatsappContract> as WhatsappContract;

    registerWhatsappTools(registry, { whatsapp: fakeWhatsapp, settings });

    // SALES_B cannot read SALES_A's thread (404)
    const denied = await registry.executeCall(
      {
        actor: SALES_B,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 0,
        idempotencyKey: 'r1:0:0',
      },
      {
        id: 'tc1',
        name: 'whatsapp_get_messages',
        rawArguments: JSON.stringify({ conversationId: 'wa_1' }),
      },
    );
    expect(denied.action.status).toBe('FAILED');
    expect(denied.action.errorCode).toBe('NOT_FOUND');

    // When ai.requireWhatsappApproval=true, single reply queues WRITE_APPROVAL
    settings.requireWhatsappApproval = true;
    const staged = await registry.executeCall(
      {
        actor: SALES_A,
        runId: 'r1',
        conversationId: 'c1',
        step: 0,
        callIndex: 1,
        idempotencyKey: 'r1:0:1',
      },
      {
        id: 'tc2',
        name: 'whatsapp_send_reply',
        rawArguments: JSON.stringify({ conversationId: 'wa_1', text: 'Sure, 11 AM works!' }),
      },
    );
    expect(staged.action.status).toBe('PENDING_APPROVAL');
  });

  it('executes Flagship E2E task: reviews yesterday WhatsApp inquiries, updates leads, assigns follow-ups, replies, and isolates 409 closed-window failure', async () => {
    const repo = new FakeAssistantRepository();
    const settings = new FakeSettings();
    settings.requireWhatsappApproval = false;
    const registry = new ToolRegistry(repo);

    // 3 waiting threads: wa_anita (matched, open window), wa_rahul (matched, closed 24h window -> 409), wa_unknown (unmatched)
    const threads: WhatsappConversationDto[] = [
      makeConv({
        id: 'wa_anita',
        customerName: 'Anita Sharma',
        leadId: 'lead_anita',
        replyEligible: true,
      }),
      makeConv({
        id: 'wa_rahul',
        customerName: 'Rahul Verma',
        customerPhone: '+919800000002',
        leadId: 'lead_rahul',
        replyEligible: false,
      }),
      makeConv({
        id: 'wa_unknown',
        customerName: null,
        customerPhone: '+919899999999',
        contactMatchStatus: 'UNMATCHED',
        leadId: null,
        leadName: null,
        phoneLabel: null,
        ownerId: null,
        ownerName: null,
        canAssign: false,
        replyEligible: true,
      }),
    ];

    const leadsStore = new Map<string, LeadDto>([
      [
        'lead_anita',
        {
          id: 'lead_anita',
          name: 'Anita Sharma',
          phone: '+919876543210',
          altPhone: null,
          otherPhones: [],
          email: null,
          city: 'Siliguri',
          notes: null,
          productsOfInterest: ['MODULAR_KITCHEN'],
          source: 'WEBSITE',
          status: 'CONTACTED',
          statusChangedAt: '2026-12-03T10:00:00.000Z',
          isStuck: false,
          assignedTo: { id: SALES_A.id, name: 'Sales A' },
          lostReason: null,
          customerId: null,
          lastContactedAt: null,
          nextFollowUpAt: null,
          nextAction: null,
          estimators: [],
          team: [],
          teamLeadsCannotAssign: [],
          priority: null,
          address: null,
          contactName: null,
          country: 'IN',
          measurementAt: null,
          estimateAt: null,
          createdAt: '2026-12-01T10:00:00.000Z',
        },
      ],
      [
        'lead_rahul',
        {
          id: 'lead_rahul',
          name: 'Rahul Verma',
          phone: '+919800000002',
          altPhone: null,
          otherPhones: [],
          email: null,
          city: 'Jalpaiguri',
          notes: null,
          productsOfInterest: ['WARDROBE'],
          source: 'FACEBOOK',
          status: 'NEW',
          statusChangedAt: '2026-12-02T10:00:00.000Z',
          isStuck: false,
          assignedTo: { id: SALES_A.id, name: 'Sales A' },
          lostReason: null,
          customerId: null,
          lastContactedAt: null,
          nextFollowUpAt: null,
          nextAction: null,
          estimators: [],
          team: [],
          teamLeadsCannotAssign: [],
          priority: null,
          address: null,
          contactName: null,
          country: 'IN',
          measurementAt: null,
          estimateAt: null,
          createdAt: '2026-12-02T10:00:00.000Z',
        },
      ],
    ]);

    const sentReplies: Array<{ conversationId: string; text: string }> = [];

    const fakeLeads = {
      updateLead: async (_actor, leadId, patch) => {
        const hit = leadsStore.get(leadId);
        if (!hit) throw AppError.notFound('Lead not found.');
        const updated: LeadDto = {
          ...hit,
          ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
          ...(patch.nextAction !== undefined ? { nextAction: patch.nextAction } : {}),
          ...(patch.nextFollowUpAt !== undefined
            ? { nextFollowUpAt: patch.nextFollowUpAt ? patch.nextFollowUpAt.toISOString() : null }
            : {}),
        };
        leadsStore.set(leadId, updated);
        return updated;
      },
    } as Partial<LeadsPublicContract> as LeadsPublicContract;

    const fakeWhatsapp = {
      listConversations: async () => ({ items: threads, total: threads.length }),
      sendReply: async (_actor, conversationId, body) => {
        if (conversationId === 'wa_rahul') {
          throw AppError.conflict(
            '24-hour customer reply window is closed; send a template instead.',
          );
        }
        sentReplies.push({ conversationId, text: body.text });
        return {
          outcome: 'accepted' as const,
          errorCode: null,
          errorMessage: null,
          message: {
            id: `msg_${sentReplies.length}`,
            conversationId,
            direction: 'OUTBOUND' as const,
            type: 'text' as const,
            text: body.text,
            status: 'sent' as const,
            providerMessageId: 'pm_1',
            wamid: 'wamid_1',
            senderUserId: ADMIN.id,
            clientRequestId: body.clientRequestId,
            errorCode: null,
            errorMessage: null,
            mediaAvailable: false,
            mediaMimeType: null,
            mediaFilename: null,
            templateName: null,
            timestamp: '2026-12-04T09:00:00.000Z',
            createdAt: '2026-12-04T09:00:00.000Z',
          },
        };
      },
    } as Partial<WhatsappContract> as WhatsappContract;

    registerLeadsAndCustomersTools(registry, {
      leads: fakeLeads,
      customers: {} as CustomersPublicContract,
    });
    registerWhatsappTools(registry, { whatsapp: fakeWhatsapp, settings });

    const llm = new ScriptedLlmAdapter([
      // Step 1: discover waiting WhatsApp conversations
      {
        content: null,
        toolCalls: [
          {
            id: 'c_list',
            name: 'whatsapp_list_conversations',
            rawArguments: JSON.stringify({ waitingOnly: true }),
          },
        ],
        usage: { promptTokens: 100, completionTokens: 20 },
      },
      // Step 2: update both matched leads with follow-up + send replies (wa_anita succeeds, wa_rahul 409 fails)
      {
        content: null,
        toolCalls: [
          {
            id: 'c_upd_anita',
            name: 'leads_update',
            rawArguments: JSON.stringify({
              leadId: 'lead_anita',
              notes: 'Requested site measurement on WhatsApp',
              nextAction: 'Confirm site measurement slot',
              nextFollowUpAt: '2026-12-05T05:30:00.000Z',
            }),
          },
          {
            id: 'c_upd_rahul',
            name: 'leads_update',
            rawArguments: JSON.stringify({
              leadId: 'lead_rahul',
              notes: 'Wardrobe inquiry waiting on WhatsApp',
              nextAction: 'Follow up with template message',
            }),
          },
          {
            id: 'c_rep_anita',
            name: 'whatsapp_send_reply',
            rawArguments: JSON.stringify({
              conversationId: 'wa_anita',
              text: 'Hi Anita! We have noted your measurement request and our team will confirm your slot shortly.',
            }),
          },
          {
            id: 'c_rep_rahul',
            name: 'whatsapp_send_reply',
            rawArguments: JSON.stringify({
              conversationId: 'wa_rahul',
              text: 'Hi Rahul! Sharing details on your wardrobe inquiry.',
            }),
          },
        ],
        usage: { promptTokens: 220, completionTokens: 80 },
      },
      // Step 3: final report summarizing succeeded updates/replies, 409 closed window, and unmatched thread
      {
        content: JSON.stringify({
          answer:
            'Updated Anita Sharma and Rahul Verma leads with follow-ups and replied to Anita. Rahul’s 24-hour window is closed (needs an approved template), and +919899999999 is unmatched to any lead.',
          citations: [
            { kind: 'LEAD', id: 'lead_anita', label: 'Anita Sharma' },
            { kind: 'LEAD', id: 'lead_rahul', label: 'Rahul Verma' },
            { kind: 'WHATSAPP', id: 'wa_anita', label: 'Anita Sharma Chat' },
            { kind: 'WHATSAPP', id: 'wa_unknown', label: '+919899999999' },
          ],
          needsClarification: false,
        }),
        toolCalls: [],
        usage: { promptTokens: 300, completionTokens: 60 },
      },
    ]);

    const conv = await new CreateConversationUseCase(repo).execute(ADMIN, {});
    const orchestrator = new RunAssistantTurnUseCase(repo, llm, registry, settings);
    const out = await orchestrator.execute({
      actor: ADMIN,
      conversationId: conv.id,
      content:
        "Review yesterday's WhatsApp inquiries, update the matching leads, assign follow-ups, and reply to customers who are waiting.",
    });

    // Healthy updates and replies completed end to end
    expect(leadsStore.get('lead_anita')?.nextAction).toBe('Confirm site measurement slot');
    expect(leadsStore.get('lead_rahul')?.nextAction).toBe('Follow up with template message');
    expect(sentReplies).toHaveLength(1);
    expect(sentReplies[0]?.conversationId).toBe('wa_anita');

    // Run status is PARTIAL with exact server-verified ledger
    expect(repo.runs.get(out.runId)?.status).toBe('PARTIAL');
    expect(out.response.actionsTaken.map((a) => a.callId)).toEqual([
      'c_list',
      'c_upd_anita',
      'c_upd_rahul',
      'c_rep_anita',
    ]);
    expect(out.response.partialFailures).toHaveLength(1);
    expect(out.response.partialFailures[0]).toMatchObject({
      callId: 'c_rep_rahul',
      errorCode: 'CONFLICT',
    });
  });
});
