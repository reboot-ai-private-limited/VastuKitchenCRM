import { z } from 'zod';
import { paginatedSchema } from './pagination.js';

export const WHATSAPP_DIRECTIONS = ['INBOUND', 'OUTBOUND'] as const;
export const whatsappDirectionSchema = z.enum(WHATSAPP_DIRECTIONS);
export type WhatsappDirection = z.infer<typeof whatsappDirectionSchema>;

export const WHATSAPP_MESSAGE_TYPES = [
  'text',
  'image',
  'video',
  'audio',
  'document',
  'sticker',
  'location',
  'contacts',
  'unknown',
] as const;
export const whatsappMessageTypeSchema = z.enum(WHATSAPP_MESSAGE_TYPES);
export type WhatsappMessageType = z.infer<typeof whatsappMessageTypeSchema>;

export const WHATSAPP_DELIVERY_STATUSES = [
  'pending',
  'sent',
  'delivered',
  'read',
  'failed',
  'uncertain',
] as const;
export const whatsappDeliveryStatusSchema = z.enum(WHATSAPP_DELIVERY_STATUSES);
export type WhatsappDeliveryStatus = z.infer<typeof whatsappDeliveryStatusSchema>;

export const WHATSAPP_CONTACT_MATCH_STATUSES = ['MATCHED', 'UNMATCHED', 'AMBIGUOUS'] as const;
export const whatsappContactMatchStatusSchema = z.enum(WHATSAPP_CONTACT_MATCH_STATUSES);
export type WhatsappContactMatchStatus = z.infer<typeof whatsappContactMatchStatusSchema>;

export const whatsappMessageSchema = z.object({
  id: z.string(),
  conversationId: z.string(),
  direction: whatsappDirectionSchema,
  type: whatsappMessageTypeSchema,
  text: z.string().nullable(),
  status: whatsappDeliveryStatusSchema,
  providerMessageId: z.string().nullable(),
  wamid: z.string().nullable(),
  senderUserId: z.string().nullable(),
  clientRequestId: z.string().nullable(),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
  timestamp: z.string(),
  createdAt: z.string(),
});
export type WhatsappMessageDto = z.infer<typeof whatsappMessageSchema>;

export const whatsappConversationSchema = z.object({
  id: z.string(),
  businessPhoneNumberId: z.string(),
  customerAddress: z.string(),
  customerPhone: z.string().nullable(),
  customerName: z.string().nullable(),
  lastMessageText: z.string().nullable(),
  lastMessageType: whatsappMessageTypeSchema.nullable(),
  lastMessageDirection: whatsappDirectionSchema.nullable(),
  lastMessageStatus: whatsappDeliveryStatusSchema.nullable(),
  lastMessageAt: z.string().nullable(),
  lastInboundAt: z.string().nullable(),
  replyEligible: z.boolean(),
  replyWindowExpiresAt: z.string().nullable(),
  unreadCount: z.number().int().min(0),
  contactMatchStatus: whatsappContactMatchStatusSchema,
  leadId: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WhatsappConversationDto = z.infer<typeof whatsappConversationSchema>;

export const listWhatsappConversationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
  search: z.string().trim().max(120).optional(),
});
export type ListWhatsappConversationsQueryDto = z.infer<
  typeof listWhatsappConversationsQuerySchema
>;

export const listWhatsappMessagesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  /** Optional message ID cursor: returns messages strictly older than this message. */
  before: z.string().trim().min(1).optional(),
});
export type ListWhatsappMessagesQueryDto = z.infer<typeof listWhatsappMessagesQuerySchema>;

export const whatsappConversationIdParamsSchema = z.object({
  id: z.string().min(1),
});

export const markWhatsappReadBodySchema = z.object({
  lastReadMessageId: z.string().min(1).optional(),
});
export type MarkWhatsappReadBodyDto = z.infer<typeof markWhatsappReadBodySchema>;

export const markWhatsappReadResultSchema = z.object({
  conversationId: z.string(),
  lastReadMessageId: z.string().nullable(),
  lastReadAt: z.string(),
});
export type MarkWhatsappReadResultDto = z.infer<typeof markWhatsappReadResultSchema>;

export const sendWhatsappMessageBodySchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty.').max(4096),
  clientRequestId: z.string().trim().min(8).max(128),
});
export type SendWhatsappMessageBodyDto = z.infer<typeof sendWhatsappMessageBodySchema>;

export const SEND_WHATSAPP_OUTCOMES = ['accepted', 'deduplicated', 'failed', 'uncertain'] as const;
export const sendWhatsappMessageResultSchema = z.object({
  message: whatsappMessageSchema,
  outcome: z.enum(SEND_WHATSAPP_OUTCOMES),
  errorCode: z.string().nullable(),
  errorMessage: z.string().nullable(),
});
export type SendWhatsappMessageResultDto = z.infer<typeof sendWhatsappMessageResultSchema>;

export const whatsappConversationPageSchema = paginatedSchema(whatsappConversationSchema);
export const whatsappMessagePageSchema = paginatedSchema(whatsappMessageSchema);
