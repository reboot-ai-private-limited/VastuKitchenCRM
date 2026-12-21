import type {
  MarkWhatsappReadResultDto,
  SendWhatsappMessageResultDto,
  WhatsappConversationDto,
  WhatsappMessageDto,
} from '@vastu/contracts';
import type {
  ScopedWhatsappConversation,
  SendWhatsappMessageOutcome,
} from '../application/usecases/whatsapp.usecases.js';
import { getReplyEligibility, type WhatsappMessage } from '../domain/conversation.entity.js';
import type { WhatsappReadState } from '../domain/whatsapp.repository.port.js';

export function toWhatsappConversationDto(
  scoped: ScopedWhatsappConversation,
): WhatsappConversationDto {
  const { conversation: entity, unreadCount, match } = scoped;
  const { replyEligible, replyWindowExpiresAt } = getReplyEligibility(entity);
  return {
    id: entity.id,
    businessPhoneNumberId: entity.businessPhoneNumberId,
    customerAddress: entity.customerAddress,
    customerPhone: entity.customerPhone,
    customerName: entity.customerName,
    lastMessageText: entity.lastMessageText,
    lastMessageType: entity.lastMessageType,
    lastMessageDirection: entity.lastMessageDirection,
    lastMessageStatus: entity.lastMessageStatus,
    lastMessageAt: entity.lastMessageAt ? entity.lastMessageAt.toISOString() : null,
    lastInboundAt: entity.lastInboundAt ? entity.lastInboundAt.toISOString() : null,
    replyEligible,
    replyWindowExpiresAt: replyWindowExpiresAt ? replyWindowExpiresAt.toISOString() : null,
    status: entity.status,
    unreadCount,
    contactMatchStatus: match.contactMatchStatus,
    leadId: match.leadId,
    leadName: match.crmName,
    phoneLabel: match.phoneLabel ?? null,
    ownerId: match.assignedToId,
    ownerName: match.ownerName ?? null,
    canAssign: match.canAssign ?? false,
    createdAt: entity.createdAt.toISOString(),
    updatedAt: entity.updatedAt.toISOString(),
  };
}

export function toWhatsappMessageDto(entity: WhatsappMessage): WhatsappMessageDto {
  return {
    id: entity.id,
    conversationId: entity.conversationId,
    direction: entity.direction,
    type: entity.type,
    text: entity.text,
    status: entity.status,
    providerMessageId: entity.providerMessageId,
    wamid: entity.wamid,
    senderUserId: entity.senderUserId,
    clientRequestId: entity.clientRequestId,
    errorCode: entity.errorCode,
    errorMessage: entity.errorMessage,
    mediaAvailable: entity.mediaMeta !== null,
    mediaMimeType: entity.mediaMeta?.mimeType ?? null,
    mediaFilename: entity.mediaMeta?.filename ?? null,
    templateName: entity.templateName,
    timestamp: entity.timestamp.toISOString(),
    createdAt: entity.createdAt.toISOString(),
  };
}

export function toMarkReadResultDto(state: WhatsappReadState): MarkWhatsappReadResultDto {
  return {
    conversationId: state.conversationId,
    lastReadMessageId: state.lastReadMessageId,
    lastReadAt: state.lastReadAt.toISOString(),
  };
}

export function toSendMessageResultDto(
  result: SendWhatsappMessageOutcome,
): SendWhatsappMessageResultDto {
  return {
    message: toWhatsappMessageDto(result.message),
    outcome: result.outcome,
    errorCode: result.errorCode,
    errorMessage: result.errorMessage,
  };
}
