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
  'template',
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
  /** True when the customer's file can be fetched from `/api/whatsapp/messages/:id/media`. */
  mediaAvailable: z.boolean().default(false),
  mediaMimeType: z.string().nullable().default(null),
  mediaFilename: z.string().nullable().default(null),
  templateName: z.string().nullable().default(null),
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
  status: z.enum(['OPEN', 'RESOLVED']).default('OPEN'),
  unreadCount: z.number().int().min(0),
  contactMatchStatus: whatsappContactMatchStatusSchema,
  leadId: z.string().nullable(),
  leadName: z.string().nullable().default(null),
  /** Whose number on the lead this is; null for the main one. */
  phoneLabel: z.string().nullable().default(null),
  ownerId: z.string().nullable().default(null),
  ownerName: z.string().nullable().default(null),
  /** The reader may hand this lead to someone. */
  canAssign: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type WhatsappConversationDto = z.infer<typeof whatsappConversationSchema>;

export const listWhatsappConversationsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(30),
  search: z.string().trim().max(120).optional(),
  status: z.enum(['OPEN', 'RESOLVED', 'ALL']).default('ALL'),
  /** `mine` = chats of leads the reader owns. Only matters to someone who sees the team's chats. */
  view: z.enum(['mine', 'all']).default('all'),
  /** A user id, `unassigned`, or `unknown` (Admin: numbers on no lead, or on two). */
  owner: z.string().trim().min(1).max(64).optional(),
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

export const whatsappTemplateVariableSchema = z.object({
  /** Slot id, e.g. `body.1`, `header.1`, `button.0.1`. */
  id: z.string(),
  component: z.string(),
  token: z.string(),
});

export const whatsappTemplateSchema = z.object({
  id: z.string(),
  name: z.string(),
  language: z.string(),
  category: z.string(),
  status: z.string(),
  bodyText: z.string().nullable(),
  /** The approved wording of a text header and of the footer, for the preview. */
  headerText: z.string().nullable().default(null),
  footerText: z.string().nullable().default(null),
  variables: z.array(whatsappTemplateVariableSchema),
  buttons: z
    .array(
      z.object({
        index: z.number().int(),
        type: z.string(),
        text: z.string(),
        url: z.string().nullable(),
        phoneNumber: z.string().nullable(),
      }),
    )
    .default([]),
  /** `null` when the template header is not an image, video or document. */
  headerMedia: z
    .object({
      format: z.enum(['IMAGE', 'VIDEO', 'DOCUMENT']),
      hasStoredFile: z.boolean(),
      /** The stored file can be previewed through `GET /whatsapp/templates/:id/header`. */
      hasPreview: z.boolean().default(false),
      /** WhatsApp's own sample picture (templates made in WhatsApp Manager); may expire. */
      sampleUrl: z.string().nullable().default(null),
    })
    .nullable(),
});
export type WhatsappTemplateDto = z.infer<typeof whatsappTemplateSchema>;
export const whatsappTemplateListSchema = z.array(whatsappTemplateSchema);

export const sendWhatsappTemplateBodySchema = z.object({
  templateId: z.string().trim().min(1),
  variables: z.record(z.string(), z.string().max(1024)).default({}),
  /** Public https link; required only for a media-header template with no stored file. */
  headerMediaLink: z
    .string()
    .trim()
    .url()
    .max(2048)
    .refine((v) => v.startsWith('https://'), 'Link must start with https://')
    .optional(),
  clientRequestId: z.string().trim().min(8).max(128),
});
export type SendWhatsappTemplateBodyDto = z.infer<typeof sendWhatsappTemplateBodySchema>;

export const startWhatsappConversationBodySchema = sendWhatsappTemplateBodySchema.extend({
  /** Any phone number; normalised to E.164 on the server. */
  phone: z.string().trim().min(6).max(20),
  name: z.string().trim().max(120).optional(),
});
export type StartWhatsappConversationBodyDto = z.infer<typeof startWhatsappConversationBodySchema>;

/** Open (or make) the chat room for a number without sending anything. */
export const openWhatsappConversationBodySchema = startWhatsappConversationBodySchema.pick({
  phone: true,
  name: true,
});
export type OpenWhatsappConversationBodyDto = z.infer<typeof openWhatsappConversationBodySchema>;

export const startWhatsappConversationResultSchema = sendWhatsappMessageResultSchema.extend({
  conversation: whatsappConversationSchema,
});
export type StartWhatsappConversationResultDto = z.infer<
  typeof startWhatsappConversationResultSchema
>;

export const resolveWhatsappConversationBodySchema = z.object({ resolved: z.boolean() });
export type ResolveWhatsappConversationBodyDto = z.infer<
  typeof resolveWhatsappConversationBodySchema
>;

export const findWhatsappConversationByPhoneQuerySchema = z.object({
  phone: z.string().trim().min(6).max(20),
});

export const whatsappStreamTicketSchema = z.object({ ticket: z.string() });

export const WHATSAPP_STREAM_EVENT_TYPES = [
  'conversation.updated',
  'message.created',
  'message.status',
  'read.updated',
] as const;
export const whatsappStreamEventSchema = z.object({
  type: z.enum(WHATSAPP_STREAM_EVENT_TYPES),
  conversationId: z.string(),
  messageId: z.string().optional(),
});
export type WhatsappStreamEventDto = z.infer<typeof whatsappStreamEventSchema>;

/**
 * Attachments come from customers, so they are untrusted. Only these raster image, audio, video and
 * PDF types are ever shown as themselves; anything else (SVG, HTML, XML, unknown) is forced to a
 * plain download so it can never run script in the CRM's origin.
 */
export const SAFE_INLINE_MEDIA_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'audio/ogg',
  'audio/mpeg',
  'audio/mp4',
  'audio/aac',
  'audio/amr',
  'video/mp4',
  'video/3gpp',
  'application/pdf',
] as const;

/** `true` only for an allowlisted type (parameters such as `; codecs=opus` are ignored). */
export function isSafeInlineMediaType(contentType: string | null | undefined): boolean {
  const base = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  return (SAFE_INLINE_MEDIA_TYPES as readonly string[]).includes(base);
}

/** The type to serve: the real one when allowlisted, otherwise an opaque binary type. */
export function safeMediaContentType(contentType: string | null | undefined): string {
  return isSafeInlineMediaType(contentType)
    ? (contentType ?? '').split(';')[0]!.trim().toLowerCase()
    : 'application/octet-stream';
}
