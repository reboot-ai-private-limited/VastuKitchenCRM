import { env } from '@/config/env.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import type { SettingsPublicContract } from '@/modules/settings/settings.public.js';
import type { EventBus } from '@/shared/events/appEvents.js';
import { logger } from '@/shared/logging/logger.js';
import { WaAgentClient } from '@/shared/whatsapp/waAgentClient.js';
import { WhatsappEventBus } from './application/services/whatsappEvents.js';
import { StreamTicketStore } from './application/services/streamTickets.js';
import { GetWhatsappMediaUseCase } from './application/usecases/whatsapp.media.usecase.js';
import {
  FindWhatsappConversationByPhoneUseCase,
  GetWhatsappConversationUseCase,
  OpenWhatsappConversationUseCase,
  ResolveWhatsappConversationUseCase,
} from './application/usecases/whatsapp.ops.usecases.js';
import {
  GetWhatsappTemplateHeaderUseCase,
  ListWhatsappTemplatesUseCase,
  SendWhatsappTemplateUseCase,
  StartWhatsappConversationUseCase,
} from './application/usecases/whatsapp.templates.usecases.js';
import {
  makeFindByPhoneController,
  makeGetConversationController,
  makeOpenConversationController,
  makeListTemplatesController,
  makeMediaController,
  makeTemplateHeaderController,
  makeResolveController,
  makeSendTemplateController,
  makeStartConversationController,
} from './interface/whatsapp.controller.js';
import {
  makeStreamController,
  makeStreamTicketController,
} from './interface/whatsapp.stream.controller.js';
import { WhatsappAccess } from './application/services/whatsappAccess.js';
import {
  HandleWhatsappWebhookUseCase,
  ListWhatsappConversationsUseCase,
  ListWhatsappMessagesUseCase,
  MarkWhatsappReadUseCase,
  SendWhatsappMessageUseCase,
} from './application/usecases/whatsapp.usecases.js';
import { MongoWhatsappRepository } from './infrastructure/mongoWhatsapp.adapter.js';
import {
  UnconfiguredInboxMessenger,
  WaAgentInboxMessenger,
} from './infrastructure/waAgentInboxMessenger.adapter.js';
import {
  makeListConversationsController,
  makeListMessagesController,
  makeMarkReadController,
  makeSendMessageController,
  makeWebhookController,
} from './interface/whatsapp.controller.js';
import {
  toMarkReadResultDto,
  toSendMessageResultDto,
  toWhatsappConversationDto,
  toWhatsappMessageDto,
} from './interface/whatsapp.mapper.js';
import { buildWhatsappRouter } from './interface/whatsapp.route.js';
import type { WhatsappContract } from './whatsapp.public.js';

export interface WhatsappDeps {
  leads: LeadsPublicContract;
  settings?: SettingsPublicContract;
  events?: EventBus;
}

export function buildWhatsappContainer({ leads, settings, events }: WhatsappDeps) {
  const repo = new MongoWhatsappRepository();
  const access = new WhatsappAccess(
    repo,
    {
      findContactsByPhones: (phones) => leads.findContactsByPhones(phones),
      findContactPhones: (filter) => leads.findContactPhones(filter),
    },
    async () => (settings ? settings.get('leads.leadersHandOutUnassigned') : true),
    async () => (settings ? settings.get('whatsapp.leadersSeeAll') : true),
  );
  const messenger =
    env.WA_AGENT_API_KEY && env.WA_AGENT_PHONE_NUMBER_ID
      ? new WaAgentInboxMessenger(
          new WaAgentClient({
            apiKey: env.WA_AGENT_API_KEY,
            phoneNumberId: env.WA_AGENT_PHONE_NUMBER_ID,
            baseUrl: env.WA_AGENT_BASE_URL,
          }),
        )
      : new UnconfiguredInboxMessenger();

  const bus = new WhatsappEventBus();
  const tickets = new StreamTicketStore();
  const businessNumber = env.WA_AGENT_PHONE_NUMBER_ID ?? '';
  const outboundOn = () => env.WHATSAPP_OUTBOUND_ENABLED;
  const handleWebhook = new HandleWhatsappWebhookUseCase(repo, bus, events);
  const listConversations = new ListWhatsappConversationsUseCase(repo, access);
  const listMessages = new ListWhatsappMessagesUseCase(repo, access);
  const markRead = new MarkWhatsappReadUseCase(repo, access, bus);
  const sendMessage = new SendWhatsappMessageUseCase(
    repo,
    access,
    messenger,
    outboundOn,
    () => new Date(),
    bus,
    events,
  );
  const listTemplates = new ListWhatsappTemplatesUseCase(messenger);
  const templateHeader = new GetWhatsappTemplateHeaderUseCase(messenger);
  const sendTemplate = new SendWhatsappTemplateUseCase(
    repo,
    access,
    messenger,
    outboundOn,
    () => new Date(),
    bus,
    events,
  );
  const startConversation = new StartWhatsappConversationUseCase(
    repo,
    access,
    messenger,
    businessNumber,
    outboundOn,
    () => new Date(),
    bus,
    events,
  );
  const resolve = new ResolveWhatsappConversationUseCase(repo, access, bus);
  const findByPhone = new FindWhatsappConversationByPhoneUseCase(repo, access, businessNumber);
  const openConversation = new OpenWhatsappConversationUseCase(repo, access, businessNumber);
  const getConversation = new GetWhatsappConversationUseCase(repo, access);
  const media = new GetWhatsappMediaUseCase(repo, access, messenger);

  const contract: WhatsappContract = {
    ...(env.WHATSAPP_META_ACCESS_TOKEN && businessNumber
      ? {
          showTyping: async (phoneNumberId: string, wamid: string) => {
            if (phoneNumberId !== businessNumber || !/^\d+$/.test(phoneNumberId)) return;
            const response = await fetch(`https://graph.facebook.com/v25.0/${phoneNumberId}/messages`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.WHATSAPP_META_ACCESS_TOKEN}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                status: 'read',
                message_id: wamid,
                typing_indicator: { type: 'text' },
              }),
              redirect: 'error',
              signal: AbortSignal.timeout(3000),
            });
            if (!response.ok) {
              logger.warn({ status: response.status }, 'Meta rejected WhatsApp typing indicator');
            }
          },
        }
      : {}),
    listAccessibleConversationIds: async (actor) => {
      if (actor.role === 'ADMIN') return 'ALL';
      // The scope is exact, so every conversation in it is readable.
      const scope = await access.addressScopeFor(actor);
      const ids: string[] = [];
      const pageSize = 200;
      for (let page = 1; ; page++) {
        const res = await repo.listConversations({ page, pageSize, status: 'ALL', ...scope });
        ids.push(...res.items.map((c) => c.id));
        if (res.items.length === 0 || page * pageSize >= res.total) break;
      }
      return ids;
    },
    listConversations: async (actor, query) => {
      const res = await listConversations.execute(actor, query);
      return { items: res.items.map(toWhatsappConversationDto), total: res.total };
    },
    getMessages: async (actor, conversationId, query) => {
      const res = await listMessages.execute(actor, {
        conversationId,
        page: query.page,
        pageSize: query.pageSize,
        ...(query.before ? { before: query.before } : {}),
      });
      return { items: res.items.map(toWhatsappMessageDto), total: res.total };
    },
    findByPhone: async (actor, phone) => {
      const found = await findByPhone.execute(actor, { phone });
      return found ? toWhatsappConversationDto(found) : null;
    },
    listTemplates: () => listTemplates.execute(),
    markRead: async (actor, conversationId, lastReadMessageId) =>
      toMarkReadResultDto(
        await markRead.execute(actor, {
          conversationId,
          ...(lastReadMessageId ? { lastReadMessageId } : {}),
        }),
      ),
    resolveConversation: (actor, conversationId, resolved) =>
      resolve.execute(actor, { conversationId, resolved }),
    sendReply: async (actor, conversationId, body) =>
      toSendMessageResultDto(
        await sendMessage.execute(actor, {
          conversationId,
          text: body.text,
          clientRequestId: body.clientRequestId,
        }),
      ),
    sendTemplate: async (actor, conversationId, body) =>
      toSendMessageResultDto(
        await sendTemplate.execute(actor, {
          conversationId,
          templateId: body.templateId,
          variables: body.variables,
          ...(body.headerMediaLink ? { headerMediaLink: body.headerMediaLink } : {}),
          clientRequestId: body.clientRequestId,
        }),
      ),
    startConversation: async (actor, body) => {
      const { conversation, result } = await startConversation.execute(actor, {
        phone: body.phone,
        ...(body.name ? { name: body.name } : {}),
        templateId: body.templateId,
        variables: body.variables,
        ...(body.headerMediaLink ? { headerMediaLink: body.headerMediaLink } : {}),
        clientRequestId: body.clientRequestId,
      });
      return {
        ...toSendMessageResultDto(result),
        conversation: toWhatsappConversationDto(conversation),
      };
    },
  };

  return {
    contract,
    buildRouter: () =>
      buildWhatsappRouter({
        webhook: makeWebhookController(handleWebhook, () => env.WA_AGENT_WEBHOOK_SECRET),
        listConversations: makeListConversationsController(listConversations),
        listMessages: makeListMessagesController(listMessages),
        markRead: makeMarkReadController(markRead),
        sendMessage: makeSendMessageController(sendMessage),
        listTemplates: makeListTemplatesController(listTemplates),
        templateHeader: makeTemplateHeaderController(templateHeader),
        sendTemplate: makeSendTemplateController(sendTemplate),
        startConversation: makeStartConversationController(startConversation),
        resolve: makeResolveController(resolve),
        findByPhone: makeFindByPhoneController(findByPhone),
        openConversation: makeOpenConversationController(openConversation),
        getConversation: makeGetConversationController(getConversation),
        media: makeMediaController(media),
        streamTicket: makeStreamTicketController(tickets, () => env.WHATSAPP_STREAM_ENABLED),
        stream: makeStreamController({
          tickets,
          bus,
          access,
          isEnabled: () => env.WHATSAPP_STREAM_ENABLED,
          isPilotAdminOnly: () => env.WHATSAPP_PILOT_ADMIN_ONLY,
        }),
        isPilotAdminOnly: () => env.WHATSAPP_PILOT_ADMIN_ONLY,
      }),
  };
}
