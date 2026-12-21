import { AppError } from '@/shared/errors/AppError.js';
import type { EventBus } from '@/shared/events/appEvents.js';
import { logger } from '@/shared/logging/logger.js';
import { buildWhatsappRagDoc } from '@/shared/rag/ragDocuments.js';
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
import type { WhatsappEventPublisher } from '../services/whatsappEvents.js';
import { runOutbound, type SendWhatsappMessageOutcome } from './outbound.flow.js';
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
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly events?: WhatsappEventPublisher,
    private readonly appEvents?: EventBus,
  ) {}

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

      const inserted = await this.repo.insertInboundMessageIfNew({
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

      const created = inserted.created;
      if (created) {
        await this.repo.updateConversationOnInbound({
          conversationId: conversation.id,
          customerName,
          messageText,
          messageType,
          messageAt,
        });
        this.events?.publish({
          type: 'message.created',
          conversationId: conversation.id,
          messageId: inserted.message.id,
        });
        this.events?.publish({ type: 'conversation.updated', conversationId: conversation.id });

        if (messageType === 'text' && messageText && messageText.trim().length > 0) {
          this.appEvents?.emit('whatsapp.inboundTextReceived', {
            conversationId: conversation.id,
            messageId: inserted.message.id,
            ...(inserted.message.wamid ? { wamid: inserted.message.wamid } : {}),
            businessPhoneNumberId,
            customerPhone: addr.customerPhone,
            text: messageText,
          });
        }

        const ragDoc = buildWhatsappRagDoc({
          messageId: inserted.message.id,
          conversationId: conversation.id,
          direction: 'INBOUND',
          type: messageType,
          text: messageText,
          status: inserted.message.status,
          customerLabel: customerName ?? addr.customerPhone ?? addr.customerAddress,
          mediaFilename: event.data.media?.filename ?? null,
        });
        if (ragDoc) {
          this.appEvents?.emit('rag.documentChanged', ragDoc);
        }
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
      const applied = await this.repo.applyStatusReceipt({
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
      if (applied.updated && applied.conversationId) {
        this.events?.publish({
          type: 'message.status',
          conversationId: applied.conversationId,
          ...(applied.messageId ? { messageId: applied.messageId } : {}),
        });
        this.events?.publish({
          type: 'conversation.updated',
          conversationId: applied.conversationId,
        });
        if (event.data.status === 'failed' && applied.messageId) {
          this.appEvents?.emit('rag.documentDeleted', {
            sourceType: 'WHATSAPP',
            entityId: applied.messageId,
          });
        }
      }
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
      status?: 'OPEN' | 'RESOLVED' | 'ALL' | undefined;
      view?: 'mine' | 'all' | undefined;
      owner?: string | undefined;
    },
  ): Promise<{ items: ScopedWhatsappConversation[]; total: number }> {
    const scope = await this.access.addressScopeFor(actor, {
      view: input.view,
      owner: input.owner,
    });
    const { items: rawItems, total } = await this.repo.listConversations({
      page: input.page,
      pageSize: input.pageSize,
      search: input.search,
      status: input.status,
      ...scope,
    });

    const matches = await this.access.resolveMatchesForAddresses(
      rawItems.map((c) => c.customerAddress),
    );

    const checked = await Promise.all(
      rawItems.map(async (conversation) => ({
        conversation,
        match: await this.access.authorize(
          actor,
          matches.get(conversation.customerAddress) ?? {
            contactMatchStatus: 'UNMATCHED' as const,
            leadId: null,
            assignedToId: null,
            crmName: null,
          },
        ),
      })),
    );
    const visible = checked.flatMap(({ conversation, match }) =>
      match ? [{ conversation, match }] : [],
    );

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

    return { items, total };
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
    private readonly events?: WhatsappEventPublisher,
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

    const state = await this.repo.upsertReadState({
      conversationId: input.conversationId,
      userId: actor.id,
      lastReadMessageId: targetMessage?.id ?? null,
      lastReadAt: targetMessage?.timestamp ?? new Date(),
    });
    this.events?.publish({
      type: 'read.updated',
      conversationId: input.conversationId,
      userId: actor.id,
    });
    return state;
  }
}

export type { SendWhatsappMessageOutcome } from './outbound.flow.js';

export class SendWhatsappMessageUseCase {
  constructor(
    private readonly repo: WhatsappRepositoryPort,
    private readonly access: WhatsappAccess,
    private readonly messenger: WhatsappMessengerPort,
    private readonly isOutboundEnabled: () => boolean = () => true,
    private readonly now: () => Date = () => new Date(),
    private readonly events?: WhatsappEventPublisher,
    private readonly appEvents?: EventBus,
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

    const idempotencyKey = `crm-wa:${conversation.id}:${input.clientRequestId}`.slice(0, 255);
    return runOutbound(
      {
        repo: this.repo,
        messenger: this.messenger,
        events: this.events,
        appEvents: this.appEvents,
      },
      { conversation, senderUserId: actor.id },
      {
        conversationId: conversation.id,
        businessPhoneNumberId: conversation.businessPhoneNumberId,
        senderUserId: actor.id,
        clientRequestId: input.clientRequestId,
        text: input.text,
        timestamp: nowDate,
      },
      () =>
        this.messenger.sendText({
          to: conversation.customerPhone as string,
          body: input.text,
          idempotencyKey,
        }),
    );
  }
}
