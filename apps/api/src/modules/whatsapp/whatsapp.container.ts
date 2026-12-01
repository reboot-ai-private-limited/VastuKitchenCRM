import { env } from '@/config/env.js';
import type { LeadsPublicContract } from '@/modules/leads/leads.public.js';
import { WaAgentClient } from '@/shared/whatsapp/waAgentClient.js';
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

  const handleWebhook = new HandleWhatsappWebhookUseCase(repo);
  const listConversations = new ListWhatsappConversationsUseCase(repo, access);
  const listMessages = new ListWhatsappMessagesUseCase(repo, access);
  const markRead = new MarkWhatsappReadUseCase(repo, access);
  const sendMessage = new SendWhatsappMessageUseCase(
    repo,
    access,
    messenger,
    () => env.WHATSAPP_OUTBOUND_ENABLED,
  );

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
        isPilotAdminOnly: () => env.WHATSAPP_PILOT_ADMIN_ONLY,
      }),
  };
}
