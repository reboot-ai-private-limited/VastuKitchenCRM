import mongoose, { Schema, type Model, type Types } from 'mongoose';
import {
  WHATSAPP_DELIVERY_STATUSES,
  WHATSAPP_DIRECTIONS,
  WHATSAPP_MESSAGE_TYPES,
  type WhatsappDeliveryStatus,
  type WhatsappDirection,
  type WhatsappMessageType,
} from '@vastu/contracts';

export interface WhatsappConversationDoc {
  businessPhoneNumberId: string;
  customerAddress: string;
  customerPhone: string | null;
  customerName: string | null;
  lastMessageText: string | null;
  lastMessageType: WhatsappMessageType | null;
  lastMessageDirection: WhatsappDirection | null;
  lastMessageStatus: WhatsappDeliveryStatus | null;
  lastMessageAt: Date | null;
  lastInboundAt: Date | null;
  status?: 'OPEN' | 'RESOLVED';
  createdAt: Date;
  updatedAt: Date;
}

const conversationSchema = new Schema<WhatsappConversationDoc>(
  {
    businessPhoneNumberId: { type: String, required: true },
    customerAddress: { type: String, required: true },
    customerPhone: { type: String, default: null },
    customerName: { type: String, default: null },
    lastMessageText: { type: String, default: null },
    lastMessageType: { type: String, enum: WHATSAPP_MESSAGE_TYPES, default: null },
    lastMessageDirection: { type: String, enum: WHATSAPP_DIRECTIONS, default: null },
    lastMessageStatus: { type: String, enum: WHATSAPP_DELIVERY_STATUSES, default: null },
    lastMessageAt: { type: Date, default: null },
    lastInboundAt: { type: Date, default: null },
    status: { type: String, enum: ['OPEN', 'RESOLVED'], default: 'OPEN' },
  },
  { timestamps: true, collection: 'whatsapp_conversations' },
);

conversationSchema.index({ businessPhoneNumberId: 1, customerAddress: 1 }, { unique: true });
conversationSchema.index({ lastMessageAt: -1, _id: -1 });

export const WhatsappConversationModel: Model<WhatsappConversationDoc> =
  (mongoose.models['WhatsappConversation'] as Model<WhatsappConversationDoc>) ??
  mongoose.model<WhatsappConversationDoc>('WhatsappConversation', conversationSchema);

export interface WhatsappMessageDoc {
  conversationId: Types.ObjectId;
  businessPhoneNumberId: string;
  direction: WhatsappDirection;
  type: WhatsappMessageType;
  text: string | null;
  status: WhatsappDeliveryStatus;
  providerMessageId: string | null;
  wamid: string | null;
  providerDeliveryId: string | null;
  senderUserId: Types.ObjectId | null;
  clientRequestId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  replyToWamid: string | null;
  mediaMeta: {
    id: string;
    type: string;
    mimeType: string | null;
    filename: string | null;
  } | null;
  templateName?: string | null;
  timestamp: Date;
  createdAt: Date;
}

const messageSchema = new Schema<WhatsappMessageDoc>(
  {
    conversationId: { type: Schema.Types.ObjectId, required: true, ref: 'WhatsappConversation' },
    businessPhoneNumberId: { type: String, required: true },
    direction: { type: String, enum: WHATSAPP_DIRECTIONS, required: true },
    type: { type: String, enum: WHATSAPP_MESSAGE_TYPES, required: true },
    text: { type: String, default: null },
    status: { type: String, enum: WHATSAPP_DELIVERY_STATUSES, required: true },
    providerMessageId: { type: String, default: null },
    wamid: { type: String, default: null },
    providerDeliveryId: { type: String, default: null },
    senderUserId: { type: Schema.Types.ObjectId, default: null },
    clientRequestId: { type: String, default: null },
    errorCode: { type: String, default: null },
    errorMessage: { type: String, default: null },
    replyToWamid: { type: String, default: null },
    mediaMeta: {
      type: new Schema(
        {
          id: { type: String, required: true },
          type: { type: String, required: true },
          mimeType: { type: String, default: null },
          filename: { type: String, default: null },
        },
        { _id: false },
      ),
      default: null,
    },
    templateName: { type: String, default: null },
    timestamp: { type: Date, required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'whatsapp_messages' },
);

messageSchema.index({ conversationId: 1, timestamp: -1, _id: -1 });
messageSchema.index(
  { wamid: 1 },
  { unique: true, partialFilterExpression: { wamid: { $type: 'string' } } },
);
messageSchema.index(
  { providerMessageId: 1 },
  { unique: true, partialFilterExpression: { providerMessageId: { $type: 'string' } } },
);
messageSchema.index(
  { conversationId: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: 'string' } } },
);

export const WhatsappMessageModel: Model<WhatsappMessageDoc> =
  (mongoose.models['WhatsappMessage'] as Model<WhatsappMessageDoc>) ??
  mongoose.model<WhatsappMessageDoc>('WhatsappMessage', messageSchema);

export interface WhatsappWebhookDeliveryDoc {
  deliveryId: string;
  eventType: string;
  receivedAt: Date;
}

const deliverySchema = new Schema<WhatsappWebhookDeliveryDoc>(
  {
    deliveryId: { type: String, required: true },
    eventType: { type: String, required: true },
    receivedAt: { type: Date, required: true },
  },
  { collection: 'whatsapp_webhook_deliveries' },
);

deliverySchema.index({ deliveryId: 1 }, { unique: true });
deliverySchema.index({ receivedAt: 1 }, { expireAfterSeconds: 30 * 86_400 });

export const WhatsappWebhookDeliveryModel: Model<WhatsappWebhookDeliveryDoc> =
  (mongoose.models['WhatsappWebhookDelivery'] as Model<WhatsappWebhookDeliveryDoc>) ??
  mongoose.model<WhatsappWebhookDeliveryDoc>('WhatsappWebhookDelivery', deliverySchema);

export interface WhatsappReadStateDoc {
  conversationId: Types.ObjectId;
  userId: Types.ObjectId;
  lastReadMessageId: Types.ObjectId | null;
  lastReadAt: Date;
  updatedAt: Date;
}

const readStateSchema = new Schema<WhatsappReadStateDoc>(
  {
    conversationId: { type: Schema.Types.ObjectId, required: true, ref: 'WhatsappConversation' },
    userId: { type: Schema.Types.ObjectId, required: true },
    lastReadMessageId: { type: Schema.Types.ObjectId, default: null },
    lastReadAt: { type: Date, required: true },
  },
  { timestamps: { createdAt: false, updatedAt: true }, collection: 'whatsapp_read_states' },
);

readStateSchema.index({ conversationId: 1, userId: 1 }, { unique: true });
readStateSchema.index({ userId: 1 });

export const WhatsappReadStateModel: Model<WhatsappReadStateDoc> =
  (mongoose.models['WhatsappReadState'] as Model<WhatsappReadStateDoc>) ??
  mongoose.model<WhatsappReadStateDoc>('WhatsappReadState', readStateSchema);

export interface WhatsappPendingReceiptDoc {
  providerKey: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  errorCode: string | null;
  errorMessage: string | null;
  receivedAt: Date;
}

const pendingReceiptSchema = new Schema<WhatsappPendingReceiptDoc>(
  {
    providerKey: { type: String, required: true },
    status: { type: String, enum: ['sent', 'delivered', 'read', 'failed'], required: true },
    errorCode: { type: String, default: null },
    errorMessage: { type: String, default: null },
    receivedAt: { type: Date, required: true },
  },
  { collection: 'whatsapp_pending_receipts' },
);

pendingReceiptSchema.index({ providerKey: 1 }, { unique: true });
pendingReceiptSchema.index({ receivedAt: 1 }, { expireAfterSeconds: 3600 });

export const WhatsappPendingReceiptModel: Model<WhatsappPendingReceiptDoc> =
  (mongoose.models['WhatsappPendingReceipt'] as Model<WhatsappPendingReceiptDoc>) ??
  mongoose.model<WhatsappPendingReceiptDoc>('WhatsappPendingReceipt', pendingReceiptSchema);
