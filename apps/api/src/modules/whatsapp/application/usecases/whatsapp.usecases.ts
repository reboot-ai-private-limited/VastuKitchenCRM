import { AppError } from '@/shared/errors/AppError.js';
import { logger } from '@/shared/logging/logger.js';
import { WaAgentError } from '@/shared/whatsapp/waAgentClient.js';
import {
  waAgentWebhookEventSchema,
  type WaAgentWebhookEvent,
} from '@/shared/whatsapp/waAgentWebhook.js';
import {
  getReplyEligibility,
  normalizeWhatsappMessageType,
  resolveCustomerAddress,
  type WhatsappConversation,
  type WhatsappMessage,
} from '../../domain/conversation.entity.js';
import type {
  WhatsappMessengerPort,
  WhatsappReadState,
  WhatsappRepositoryPort,
} from '../../domain/whatsapp.repository.port.js';
import type {
  ConversationMatchInfo,
  WhatsappAccess,
  WhatsappActor,
} from '../services/whatsappAccess.js';

export type HandleWebhookResult =
  | { kind: 'challenge'; challenge: string }
  | { kind: 'processed'; eventType: WaAgentWebhookEvent['type']; duplicate: boolean };

export interface ScopedWhatsappConversation {
  conversation: WhatsappConversation;
  unreadCount: number;
  match: ConversationMatchInfo;
}

function parseEventDate(raw: string): Date {
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? new Date(ms) : new Date();
}

export class HandleWhatsappWebhookUseCase {
  constructor(private readonly repo: WhatsappRepositoryPort) {}

  async execute(input: {
    payload: unknown;
    deliveryId?: string | undefined;
  }): Promise<HandleWebhookResult> {
    const parsed = waAgentWebhookEventSchema.safeParse(input.payload);
    if (!parsed.success) {
      logger.warn({ issues: parsed.error.issues.length }, 'Invalid WA AGENT webhook payload');
      throw AppError.badRequest('Invalid WhatsApp webhook payload.');
    }

    const event = parsed.data;
    const deliveryId = input.deliveryId?.trim() || event.id;

    if (event.type === 'webhook.test') {
      if (event.data.challenge) {
        return { kind: 'challenge', challenge: event.data.challenge };
      }
      return { kind: 'processed', eventType: event.type, duplicate: false };
    }

    if (event.type === 'message.received') {
      const addr = resolveCustomerAddress(event.data.from);
      if (!addr) {
        logger.warn({ deliveryId }, 'Skipping inbound WhatsApp message with no sender address');
        await this.repo.recordWebhookDeliveryIfNew({
          deliveryId,
          eventType: event.type,
          receivedAt: new Date(),
        });
        return { kind: 'processed', eventType: event.type, duplicate: false };
      }

      const businessPhoneNumberId = event.data.to.phone_number_id;
      const customerName = event.data.from.name?.trim() || null;
      const messageType = normalizeWhatsappMessageType(event.data.message.type);
      const messageText = event.data.message.text ?? null;
      const messageAt = parseEventDate(event.data.message.timestamp);

      const conversation = await this.repo.findOrCreateConversation({
        businessPhoneNumberId,
        customerAddress: addr.customerAddress,
        customerPhone: addr.customerPhone,
        customerName,
      });

      const { created } = await this.repo.insertInboundMessageIfNew({
        conversationId: conversation.id,
        businessPhoneNumberId,
        providerDeliveryId: deliveryId,
        providerMessageId: event.data.message.id,
        wamid: event.data.message.wamid,
        type: messageType,
        text: messageText,
        replyToWamid: event.data.message.reply_to_wamid ?? null,
        mediaMeta: event.data.media
          ? {
              id: event.data.media.id,
              type: event.data.media.type,
              mimeType: event.data.media.mime_type ?? null,
              filename: event.data.media.filename ?? null,
            }
          : null,
        timestamp: messageAt,
      });

      if (created) {
        await this.repo.updateConversationOnInbound({
          conversationId: conversation.id,
          customerName,
          messageText,
          messageType,
          messageAt,
        });
      }

      await this.repo.recordWebhookDeliveryIfNew({
        deliveryId,
        eventType: event.type,
        receivedAt: new Date(),
      });

      return { kind: 'processed', eventType: event.type, duplicate: !created };
    }

    // `message.status`: apply delivery receipt monotonically (including buffering early receipts).
    const isNew = await this.repo.recordWebhookDeliveryIfNew({
      deliveryId,
      eventType: event.type,
      receivedAt: new Date(),
    });
    if (isNew) {
      await this.repo.applyStatusReceipt({
        providerMessageId: event.data.message_id,
        wamid: event.data.wamid ?? null,
        status: event.data.status,
        errorCode:
          event.data.error?.code !== undefined && event.data.error?.code !== null
            ? String(event.data.error.code)
            : null,
        errorMessage: event.data.error?.title ?? null,
        timestamp: parseEventDate(event.data.timestamp),
      });
    }
    return { kind: 'processed', eventType: event.type, duplicate: !isNew };
  }
}

export class ListWhatsappConversationsUseCase {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly access: WhatsappAccess,
  ) {}

  async execute(
    actor: WhatsappActor,
    input: {
      page: number;
      pageSize: number;
      search?: string | undefined;
    },
  ): Promise<{ items: ScopedWhatsappConversation[]; total: number }> {
    const allowedCustomerAddresses = await this.access.allowedAddressesFor(actor);
    const { items: rawItems, total: rawTotal } = await this.repo.listConversations({
      page: input.page,
      pageSize: input.pageSize,
      search: input.search,
      allowedCustomerAddresses,
    });

    const matches = await this.access.resolveMatchesForAddresses(
      rawItems.map((c) => c.customerAddress),
    );

    const visible = rawItems
      .map((conversation) => ({
        conversation,
        match: matches.get(conversation.customerAddress) ?? {
          contactMatchStatus: 'UNMATCHED' as const,
          leadId: null,
          assignedToId: null,
          crmName: null,
        },
      }))
      .filter(({ match }) => this.access.canAccessMatch(actor, match));

    const unreadByConv = await this.repo.countUnreadByConversation(
      actor.id,
      visible.map((v) => v.conversation.id),
    );

    const items: ScopedWhatsappConversation[] = visible.map(({ conversation, match }) => ({
      conversation: {
        ...conversation,
        customerName: conversation.customerName ?? match.crmName,
      },
      unreadCount: unreadByConv.get(conversation.id) ?? 0,
      match,
    }));

    // For non-admin ALL-scope users where unmatched/ambiguous rows were filtered out, adjust total.
    const filteredOut = rawItems.length - visible.length;
    return { items, total: Math.max(items.length, rawTotal - filteredOut) };
  }
}

export class ListWhatsappMessagesUseCase {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly access: WhatsappAccess,
  ) {}

  async execute(
    actor: WhatsappActor,
    input: {
      conversationId: string;
      page: number;
      pageSize: number;
      before?: string | undefined;
    },
  ): Promise<{ items: WhatsappMessage[]; total: number }> {
    await this.access.loadAuthorizedConversation(actor, input.conversationId);
    return this.repo.listMessages(input);
  }
}

export class MarkWhatsappReadUseCase {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly access: WhatsappAccess,
  ) {}

  async execute(
    actor: WhatsappActor,
    input: {
      conversationId: string;
      lastReadMessageId?: string | undefined;
    },
  ): Promise<WhatsappReadState> {
    await this.access.loadAuthorizedConversation(actor, input.conversationId);

    let targetMessage: WhatsappMessage | null = null;
    if (input.lastReadMessageId) {
      targetMessage = await this.repo.findMessageInConversation(
        input.conversationId,
        input.lastReadMessageId,
      );
      if (!targetMessage) {
        throw AppError.notFound('Message not found in this conversation.');
      }
    } else {
      targetMessage = await this.repo.findLatestMessage(input.conversationId);
    }

    return this.repo.upsertReadState({
      conversationId: input.conversationId,
      userId: actor.id,
      lastReadMessageId: targetMessage?.id ?? null,
      lastReadAt: targetMessage?.timestamp ?? new Date(),
    });
  }
}

export interface SendWhatsappMessageOutcome {
  message: WhatsappMessage;
  outcome: 'accepted' | 'deduplicated' | 'failed' | 'uncertain';
  errorCode: string | null;
  errorMessage: string | null;
}

export class SendWhatsappMessageUseCase {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly access: WhatsappAccess,
    private readonly messenger: WhatsappMessengerPort,
    private readonly isOutboundEnabled: () => boolean = () => true,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async execute(
    actor: WhatsappActor,
    input: {
      conversationId: string;
      text: string;
      clientRequestId: string;
    },
  ): Promise<SendWhatsappMessageOutcome> {
    if (!this.isOutboundEnabled()) {
      throw AppError.unavailable('Outbound WhatsApp replies are temporarily paused.');
    }
    if (!this.messenger.configured) {
      throw AppError.unavailable('WhatsApp messaging is not configured on the server.');
    }

    const { conversation } = await this.access.loadAuthorizedConversation(
      actor,
      input.conversationId,
    );

    const nowDate = this.now();
    const { replyEligible } = getReplyEligibility(conversation, nowDate.getTime());
    if (!replyEligible || !conversation.customerPhone) {
      throw AppError.conflict(
        'Free-text reply window is closed. Wait for the customer to message again.',
        { code: 'SERVICE_WINDOW_CLOSED' },
      );
    }

    const { message: reserved, created } = await this.repo.reserveOutboundMessage({
      conversationId: conversation.id,
      businessPhoneNumberId: conversation.businessPhoneNumberId,
      senderUserId: actor.id,
      clientRequestId: input.clientRequestId,
      text: input.text,
      timestamp: nowDate,
    });

    if (!created) {
      if (reserved.status === 'uncertain') {
        const lookupId = reserved.wamid ?? reserved.providerMessageId;
        if (lookupId) {
          try {
            const remote = await this.messenger.getMessage(lookupId);
            if (
              remote.status === 'sent' ||
              remote.status === 'delivered' ||
              remote.status === 'read'
            ) {
              const accepted = await this.repo.markOutboundAccepted({
                messageId: reserved.id,
                wamid: remote.id ?? reserved.wamid,
                providerMessageId: remote.message_id ?? reserved.providerMessageId,
              });
              return {
                message: accepted,
                outcome: 'deduplicated',
                errorCode: null,
                errorMessage: null,
              };
            }
            if (remote.status === 'failed') {
              const failed = await this.repo.markOutboundFailed({
                messageId: reserved.id,
                errorCode: 'MESSAGE_SEND_FAILED',
                errorMessage: 'WhatsApp reported that this message failed to send.',
              });
              return {
                message: failed,
                outcome: 'failed',
                errorCode: failed.errorCode,
                errorMessage: failed.errorMessage,
              };
            }
          } catch {
            // Keep uncertain without sending a second copy.
          }
        }
        return {
          message: reserved,
          outcome: 'uncertain',
          errorCode: reserved.errorCode,
          errorMessage: reserved.errorMessage,
        };
      }

      if (reserved.status === 'failed') {
        return {
          message: reserved,
          outcome: 'failed',
          errorCode: reserved.errorCode,
          errorMessage: reserved.errorMessage,
        };
      }

      return {
        message: reserved,
        outcome: 'deduplicated',
        errorCode: null,
        errorMessage: null,
      };
    }

    const idempotencyKey = `crm-wa:${conversation.id}:${input.clientRequestId}`.slice(0, 255);
    try {
      const sent = await this.messenger.sendText({
        to: conversation.customerPhone,
        body: input.text,
        idempotencyKey,
      });
      const accepted = await this.repo.markOutboundAccepted({
        messageId: reserved.id,
        wamid: sent.wamid,
        providerMessageId: sent.messageId,
      });
      return {
        message: accepted,
        outcome: sent.deduplicated ? 'deduplicated' : 'accepted',
        errorCode: null,
        errorMessage: null,
      };
    } catch (err) {
      if (err instanceof WaAgentError && !err.uncertain) {
        const failed = await this.repo.markOutboundFailed({
          messageId: reserved.id,
          errorCode: err.waCode ?? 'SEND_FAILED',
          errorMessage: err.message,
        });
        logger.warn(
          {
            conversationId: conversation.id,
            messageId: failed.id,
            senderUserId: actor.id,
            errorCode: failed.errorCode,
          },
          'WhatsApp outbound reply confirmed failed',
        );
        return {
          message: failed,
          outcome: 'failed',
          errorCode: failed.errorCode,
          errorMessage: failed.errorMessage,
        };
      }

      const errorCode =
        err instanceof WaAgentError && err.waCode ? err.waCode : 'PROVIDER_TIMEOUT';
      const uncertain = await this.repo.markOutboundUncertain({
        messageId: reserved.id,
        errorCode,
        errorMessage:
          'Delivery could not be confirmed due to a provider timeout. Verify status before resending.',
      });
      logger.error(
        {
          conversationId: conversation.id,
          messageId: uncertain.id,
          senderUserId: actor.id,
          errorCode: uncertain.errorCode,
        },
        'WhatsApp outbound reply outcome uncertain',
      );
      return {
        message: uncertain,
        outcome: 'uncertain',
        errorCode: uncertain.errorCode,
        errorMessage: uncertain.errorMessage,
      };
    }
  }
}
