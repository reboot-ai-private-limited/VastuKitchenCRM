import type { EventBus } from '@/shared/events/appEvents.js';
import { logger } from '@/shared/logging/logger.js';
import { buildWhatsappRagDoc } from '@/shared/rag/ragDocuments.js';
import { WaAgentError } from '@/shared/whatsapp/waAgentClient.js';
import type { WhatsappConversation, WhatsappMessage } from '../../domain/conversation.entity.js';
import type {
  ReserveOutboundMessageInput,
  WhatsappMessengerPort,
  WhatsappRepositoryPort,
} from '../../domain/whatsapp.repository.port.js';
import type { WhatsappEventPublisher } from '../services/whatsappEvents.js';

export interface SendWhatsappMessageOutcome {
  message: WhatsappMessage;
  outcome: 'accepted' | 'deduplicated' | 'failed' | 'uncertain';
  errorCode: string | null;
  errorMessage: string | null;
}

export interface SentRef {
  wamid: string | null;
  messageId: string | null;
  deduplicated: boolean;
}

/**
 * The reserve -> send -> accepted/failed/uncertain flow shared by free-text replies and template
 * sends: the message row exists (with a stable client request id) before the provider is called,
 * a retry or double click never sends twice, and an ambiguous timeout is reconciled by lookup
 * rather than resent.
 */
export async function runOutbound(
  deps: {
    repo: WhatsappRepositoryPort;
    messenger: WhatsappMessengerPort;
    events?: WhatsappEventPublisher | undefined;
    appEvents?: EventBus | undefined;
  },
  ctx: { conversation: WhatsappConversation; senderUserId: string },
  reserveInput: ReserveOutboundMessageInput,
  send: () => Promise<SentRef>,
): Promise<SendWhatsappMessageOutcome> {
  const { repo, messenger } = deps;
  const { conversation } = ctx;
  const emit = (type: 'message.created' | 'message.status' | 'conversation.updated', id?: string) =>
    deps.events?.publish({
      type,
      conversationId: conversation.id,
      ...(id ? { messageId: id } : {}),
    });

  const { message: reserved, created } = await repo.reserveOutboundMessage(reserveInput);

  if (!created) {
    if (reserved.status === 'uncertain') {
      const lookupId = reserved.wamid ?? reserved.providerMessageId;
      if (lookupId) {
        try {
          const remote = await messenger.getMessage(lookupId);
          if (remote.status === 'sent' || remote.status === 'delivered' || remote.status === 'read') {
            const accepted = await repo.markOutboundAccepted({
              messageId: reserved.id,
              wamid: remote.id ?? reserved.wamid,
              providerMessageId: remote.message_id ?? reserved.providerMessageId,
            });
            emit('message.status', accepted.id);
            const ragDoc = buildWhatsappRagDoc({
              messageId: accepted.id,
              conversationId: conversation.id,
              direction: 'OUTBOUND',
              type: accepted.type,
              text: accepted.text,
              status: accepted.status,
              customerLabel:
                conversation.customerName ??
                conversation.customerPhone ??
                conversation.customerAddress,
              templateName: accepted.templateName,
            });
            if (ragDoc) deps.appEvents?.emit('rag.documentChanged', ragDoc);
            return { message: accepted, outcome: 'deduplicated', errorCode: null, errorMessage: null };
          }
          if (remote.status === 'failed') {
            const failed = await repo.markOutboundFailed({
              messageId: reserved.id,
              errorCode: 'MESSAGE_SEND_FAILED',
              errorMessage: 'WhatsApp reported that this message failed to send.',
            });
            emit('message.status', failed.id);
            deps.appEvents?.emit('rag.documentDeleted', {
              sourceType: 'WHATSAPP',
              entityId: failed.id,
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

    return { message: reserved, outcome: 'deduplicated', errorCode: null, errorMessage: null };
  }

  emit('message.created', reserved.id);
  try {
    const sent = await send();
    const accepted = await repo.markOutboundAccepted({
      messageId: reserved.id,
      wamid: sent.wamid,
      providerMessageId: sent.messageId,
    });
    emit('message.status', accepted.id);
    emit('conversation.updated');
    const ragDoc = buildWhatsappRagDoc({
      messageId: accepted.id,
      conversationId: conversation.id,
      direction: 'OUTBOUND',
      type: accepted.type,
      text: accepted.text,
      status: accepted.status,
      customerLabel:
        conversation.customerName ?? conversation.customerPhone ?? conversation.customerAddress,
      templateName: accepted.templateName,
    });
    if (ragDoc) deps.appEvents?.emit('rag.documentChanged', ragDoc);
    return {
      message: accepted,
      outcome: sent.deduplicated ? 'deduplicated' : 'accepted',
      errorCode: null,
      errorMessage: null,
    };
  } catch (err) {
    if (err instanceof WaAgentError && !err.uncertain) {
      const failed = await repo.markOutboundFailed({
        messageId: reserved.id,
        errorCode: err.waCode ?? 'SEND_FAILED',
        errorMessage: err.message,
      });
      logger.warn(
        {
          conversationId: conversation.id,
          messageId: failed.id,
          senderUserId: ctx.senderUserId,
          errorCode: failed.errorCode,
        },
        'WhatsApp outbound reply confirmed failed',
      );
      emit('message.status', failed.id);
      return {
        message: failed,
        outcome: 'failed',
        errorCode: failed.errorCode,
        errorMessage: failed.errorMessage,
      };
    }

    const errorCode = err instanceof WaAgentError && err.waCode ? err.waCode : 'PROVIDER_TIMEOUT';
    const uncertain = await repo.markOutboundUncertain({
      messageId: reserved.id,
      errorCode,
      errorMessage:
        'Delivery could not be confirmed due to a provider timeout. Verify status before resending.',
    });
    logger.error(
      {
        conversationId: conversation.id,
        messageId: uncertain.id,
        senderUserId: ctx.senderUserId,
        errorCode: uncertain.errorCode,
      },
      'WhatsApp outbound reply outcome uncertain',
    );
    emit('message.status', uncertain.id);
    return {
      message: uncertain,
      outcome: 'uncertain',
      errorCode: uncertain.errorCode,
      errorMessage: uncertain.errorMessage,
    };
  }
}
