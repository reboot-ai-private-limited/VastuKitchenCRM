import type {
  WhatsappConversation,
  WhatsappMessage,
  WhatsappMessageMediaMeta,
} from './conversation.entity.js';
import type { WhatsappMessageType } from '@vastu/contracts';
import type { WaAgentMedia, WaAgentTemplate } from '@/shared/whatsapp/waAgentClient.js';

export interface FindOrCreateConversationInput {
  businessPhoneNumberId: string;
  customerAddress: string;
  customerPhone: string | null;
  customerName: string | null;
}

export interface InsertInboundMessageInput {
  conversationId: string;
  businessPhoneNumberId: string;
  providerDeliveryId: string | null;
  providerMessageId: string | null;
  wamid: string | null;
  type: WhatsappMessageType;
  text: string | null;
  replyToWamid: string | null;
  mediaMeta: WhatsappMessageMediaMeta | null;
  timestamp: Date;
}

export interface UpdateConversationOnInboundInput {
  conversationId: string;
  customerName: string | null;
  messageText: string | null;
  messageType: WhatsappMessageType;
  messageAt: Date;
}

export interface WhatsappReadState {
  conversationId: string;
  userId: string;
  lastReadMessageId: string | null;
  lastReadAt: Date;
}

export interface CrmContactRecord {
  id: string;
  name: string;
  phone: string;
  altPhone: string | null;
  otherPhones?: { label: string; phone: string }[] | undefined;
  assignedToId: string | null;
  assignedToName?: string | null | undefined;
  teamIds?: string[] | undefined;
  customerId: string | null;
}

export interface WhatsappCrmContactsPort {
  findContactsByPhones(phones: string[]): Promise<CrmContactRecord[]>;
  findContactPhones(filter: {
    ownerId?: string | null | undefined;
    ownedOnly?: boolean | undefined;
  }): Promise<string[]>;
}

export interface WhatsappMessengerPort {
  readonly configured: boolean;
  sendText(input: {
    to: string;
    body: string;
    idempotencyKey: string;
  }): Promise<{ wamid: string | null; messageId: string | null; deduplicated: boolean }>;
  listTemplates(): Promise<WaAgentTemplate[]>;
  sendTemplate(input: {
    to: string;
    templateId: string;
    variables: Record<string, string>;
    headerMediaLink?: string | undefined;
    idempotencyKey: string;
  }): Promise<{ wamid: string | null; messageId: string | null; deduplicated: boolean }>;
  fetchMedia(mediaId: string): Promise<WaAgentMedia>;
  fetchTemplateHeader(templateId: string): Promise<WaAgentMedia>;
  getMessage(id: string): Promise<{
    id: string | null;
    message_id: string;
    status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  }>;
}

export interface ReserveOutboundMessageInput {
  conversationId: string;
  businessPhoneNumberId: string;
  senderUserId: string;
  clientRequestId: string;
  text: string;
  /** Set when the message is an approved template rather than free text. */
  templateName?: string | undefined;
  timestamp: Date;
}

export interface WhatsappRepositoryPort {
  findOrCreateConversation(input: FindOrCreateConversationInput): Promise<WhatsappConversation>;
  insertInboundMessageIfNew(
    input: InsertInboundMessageInput,
  ): Promise<{ message: WhatsappMessage; created: boolean }>;
  updateConversationOnInbound(input: UpdateConversationOnInboundInput): Promise<void>;
  recordWebhookDeliveryIfNew(input: {
    deliveryId: string;
    eventType: string;
    receivedAt: Date;
  }): Promise<boolean>;
  findConversationById(id: string): Promise<WhatsappConversation | null>;
  listConversations(input: {
    page: number;
    pageSize: number;
    search?: string | undefined;
    /** When defined, restricts results to conversations matching one of these customer addresses. */
    allowedCustomerAddresses?: string[] | undefined;
    /** Leaves these out (the Admin's "unknown numbers"). */
    excludedCustomerAddresses?: string[] | undefined;
    status?: 'OPEN' | 'RESOLVED' | 'ALL' | undefined;
  }): Promise<{ items: WhatsappConversation[]; total: number }>;
  findConversationByAddress(input: {
    businessPhoneNumberId: string;
    customerAddress: string;
  }): Promise<WhatsappConversation | null>;
  /** The newest chat with messages for a number, under whichever business number it arrived. */
  findLatestConversationByAddress(customerAddress: string): Promise<WhatsappConversation | null>;
  setConversationStatus(conversationId: string, status: 'OPEN' | 'RESOLVED'): Promise<void>;
  findMessageById(messageId: string): Promise<WhatsappMessage | null>;
  listMessages(input: {
    conversationId: string;
    page: number;
    pageSize: number;
    before?: string | undefined;
  }): Promise<{ items: WhatsappMessage[]; total: number }>;
  findLatestMessage(conversationId: string): Promise<WhatsappMessage | null>;
  findMessageInConversation(
    conversationId: string,
    messageId: string,
  ): Promise<WhatsappMessage | null>;
  upsertReadState(input: {
    conversationId: string;
    userId: string;
    lastReadMessageId: string | null;
    lastReadAt: Date;
  }): Promise<WhatsappReadState>;
  countUnreadByConversation(
    userId: string,
    conversationIds: string[],
  ): Promise<Map<string, number>>;
  reserveOutboundMessage(
    input: ReserveOutboundMessageInput,
  ): Promise<{ message: WhatsappMessage; created: boolean }>;
  markOutboundAccepted(input: {
    messageId: string;
    wamid: string | null;
    providerMessageId: string | null;
  }): Promise<WhatsappMessage>;
  markOutboundFailed(input: {
    messageId: string;
    errorCode: string;
    errorMessage: string;
  }): Promise<WhatsappMessage>;
  markOutboundUncertain(input: {
    messageId: string;
    errorCode: string;
    errorMessage: string;
  }): Promise<WhatsappMessage>;
  applyStatusReceipt(input: {
    providerMessageId: string | null;
    wamid: string | null;
    status: 'sent' | 'delivered' | 'read' | 'failed';
    errorCode: string | null;
    errorMessage: string | null;
    timestamp: Date;
  }): Promise<{
    matched: boolean;
    updated: boolean;
    conversationId?: string;
    messageId?: string;
  }>;
}
