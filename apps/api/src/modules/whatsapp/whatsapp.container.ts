import { env } from '@/config/env.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import { WaAgentClient } from '@/shared/whatsapp/waAgentClient.js';
import { WhatsappEventBus } from './application/services/whatsappEvents.js';
import { StreamTicketStore } from './application/services/streamTickets.js';
import { GetWhatsappMediaUseCase } from './application/usecases/whatsapp.media.usecase.js';
import {
  FindWhatsappConversationByPhoneUseCase,
  ResolveWhatsappConversationUseCase,
} from './application/usecases/whatsapp.ops.usecases.js';
import {
  ListWhatsappTemplatesUseCase,
  SendWhatsappTemplateUseCase,
  StartWhatsappConversationUseCase,
} from './application/usecases/whatsapp.templates.usecases.js';
import {
  makeFindByPhoneController,
  makeListTemplatesController,
  makeMediaController,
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
import { buildWhatsappRouter } from './interface/whatsapp.route.js';
import type { WhatsappContract } from './whatsapp.public.js';

export interface WhatsappDeps {
  leads: LeadsPublicContract;
}

export function buildWhatsappContainer({ leads }: WhatsappDeps) {
  const repo = new MongoWhatsappRepository();
  const access = new WhatsappAccess(repo, {
    findContactsByPhones: (phones) => leads.findContactsByPhones(phones),
    findAssignedContactPhones: (userId) => leads.findAssignedContactPhones(userId),
  });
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
  const handleWebhook = new HandleWhatsappWebhookUseCase(repo, bus);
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
  );
  const listTemplates = new ListWhatsappTemplatesUseCase(messenger);
  const sendTemplate = new SendWhatsappTemplateUseCase(
    repo,
    access,
    messenger,
    outboundOn,
    () => new Date(),
    bus,
  );
  const startConversation = new StartWhatsappConversationUseCase(
    repo,
    access,
    messenger,
    businessNumber,
    outboundOn,
    () => new Date(),
    bus,
  );
  const resolve = new ResolveWhatsappConversationUseCase(repo, access, bus);
  const findByPhone = new FindWhatsappConversationByPhoneUseCase(repo, access, businessNumber);
  const media = new GetWhatsappMediaUseCase(repo, access, messenger);

  const contract: WhatsappContract = {};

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
        sendTemplate: makeSendTemplateController(sendTemplate),
        startConversation: makeStartConversationController(startConversation),
        resolve: makeResolveController(resolve),
        findByPhone: makeFindByPhoneController(findByPhone),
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
