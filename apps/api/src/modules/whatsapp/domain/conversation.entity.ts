import {
  WHATSAPP_MESSAGE_TYPES,
  type WhatsappDeliveryStatus,
  type WhatsappDirection,
  type WhatsappMessageType,
} from '@vastu/contracts';

export interface WhatsappConversation {
  id: string;
  businessPhoneNumberId: string;
  /** Canonical thread key for the customer: E.164 phone (`+91...`) or `user:<user_id>`. */
  customerAddress: string;
  customerPhone: string | null;
  customerName: string | null;
  lastMessageText: string | null;
  lastMessageType: WhatsappMessageType | null;
  lastMessageDirection: WhatsappDirection | null;
  lastMessageStatus: WhatsappDeliveryStatus | null;
  lastMessageAt: Date | null;
  lastInboundAt: Date | null;
  status: 'OPEN' | 'RESOLVED';
  createdAt: Date;
  updatedAt: Date;
}

export interface WhatsappMessageMediaMeta {
  id: string;
  type: string;
  mimeType: string | null;
  filename: string | null;
}

export interface WhatsappMessage {
  id: string;
  conversationId: string;
  businessPhoneNumberId: string;
  direction: WhatsappDirection;
  type: WhatsappMessageType;
  text: string | null;
  status: WhatsappDeliveryStatus;
  providerMessageId: string | null;
  wamid: string | null;
  providerDeliveryId: string | null;
  senderUserId: string | null;
  clientRequestId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  replyToWamid: string | null;
  mediaMeta: WhatsappMessageMediaMeta | null;
  templateName: string | null;
  timestamp: Date;
  createdAt: Date;
}

export const WHATSAPP_REPLY_WINDOW_MS = 24 * 60 * 60 * 1000;

const FORWARD_STATUS_RANK: Record<WhatsappDeliveryStatus, number> = {
  pending: 0,
  uncertain: 0,
  failed: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

/**
 * Computes the next delivery status monotonically:
 * - `pending`/`uncertain` -> `sent` -> `delivered` -> `read` (never moves backward).
 * - `failed` is applied only if the message has not already reached `delivered` or `read`.
 */
export function nextMonotonicStatus(
  current: WhatsappDeliveryStatus,
  incoming: 'sent' | 'delivered' | 'read' | 'failed',
): WhatsappDeliveryStatus {
  if (incoming === 'failed') {
    if (current === 'delivered' || current === 'read') return current;
    return 'failed';
  }
  return FORWARD_STATUS_RANK[incoming] > FORWARD_STATUS_RANK[current] ? incoming : current;
}

export function getReplyEligibility(
  conversation: Pick<WhatsappConversation, 'customerPhone' | 'lastInboundAt'>,
  nowMs = Date.now(),
): { replyEligible: boolean; replyWindowExpiresAt: Date | null } {
  if (!conversation.customerPhone || !conversation.lastInboundAt) {
    return { replyEligible: false, replyWindowExpiresAt: null };
  }
  const expiresMs = conversation.lastInboundAt.getTime() + WHATSAPP_REPLY_WINDOW_MS;
  return {
    replyEligible: nowMs < expiresMs,
    replyWindowExpiresAt: new Date(expiresMs),
  };
}

const KNOWN_TYPES = new Set<string>(WHATSAPP_MESSAGE_TYPES);

export function normalizeWhatsappMessageType(rawType: string): WhatsappMessageType {
  const lower = rawType.trim().toLowerCase();
  return KNOWN_TYPES.has(lower) ? (lower as WhatsappMessageType) : 'unknown';
}

/**
 * Resolves the canonical customer address for a thread. Prefers E.164 phone when available,
 * falling back to `user:<user_id>` for WhatsApp username-era senders whose phone is hidden.
 */
export function resolveCustomerAddress(from: {
  phone?: string | null | undefined;
  user_id?: string | null | undefined;
}): { customerAddress: string; customerPhone: string | null } | null {
  const phone = from.phone?.trim() ?? '';
  if (phone) {
    return { customerAddress: phone, customerPhone: phone };
  }
  const userId = from.user_id?.trim() ?? '';
  if (userId) {
    return { customerAddress: `user:${userId}`, customerPhone: null };
  }
  return null;
}
