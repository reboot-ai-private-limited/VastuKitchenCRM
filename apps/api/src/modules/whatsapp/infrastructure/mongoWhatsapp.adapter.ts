import { Types } from 'mongoose';
import {
  nextMonotonicStatus,
  type WhatsappConversation,
  type WhatsappMessage,
} from '../domain/conversation.entity.js';
import type {
  FindOrCreateConversationInput,
  InsertInboundMessageInput,
  ReserveOutboundMessageInput,
  UpdateConversationOnInboundInput,
  WhatsappReadState,
  WhatsappRepositoryPort,
} from '../domain/whatsapp.repository.port.js';
import {
  WhatsappConversationModel,
  WhatsappMessageModel,
  WhatsappPendingReceiptModel,
  WhatsappReadStateModel,
  WhatsappWebhookDeliveryModel,
  type WhatsappConversationDoc,
  type WhatsappMessageDoc,
} from './whatsapp.schemas.js';

function isDuplicateKeyError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 11000
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function toConversation(
  doc: WhatsappConversationDoc & { _id: Types.ObjectId },
): WhatsappConversation {
  return {
    id: doc._id.toString(),
    businessPhoneNumberId: doc.businessPhoneNumberId,
    customerAddress: doc.customerAddress,
    customerPhone: doc.customerPhone ?? null,
    customerName: doc.customerName ?? null,
    lastMessageText: doc.lastMessageText ?? null,
    lastMessageType: doc.lastMessageType ?? null,
    lastMessageDirection: doc.lastMessageDirection ?? null,
    lastMessageStatus: doc.lastMessageStatus ?? null,
    lastMessageAt: doc.lastMessageAt ?? null,
    lastInboundAt: doc.lastInboundAt ?? null,
    status: doc.status ?? 'OPEN',
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function toMessage(doc: WhatsappMessageDoc & { _id: Types.ObjectId }): WhatsappMessage {
  return {
    id: doc._id.toString(),
    conversationId: doc.conversationId.toString(),
    businessPhoneNumberId: doc.businessPhoneNumberId,
    direction: doc.direction,
    type: doc.type,
    text: doc.text ?? null,
    status: doc.status,
    providerMessageId: doc.providerMessageId ?? null,
    wamid: doc.wamid ?? null,
    providerDeliveryId: doc.providerDeliveryId ?? null,
    senderUserId: doc.senderUserId ? doc.senderUserId.toString() : null,
    clientRequestId: doc.clientRequestId ?? null,
    errorCode: doc.errorCode ?? null,
    errorMessage: doc.errorMessage ?? null,
    replyToWamid: doc.replyToWamid ?? null,
    mediaMeta: doc.mediaMeta ?? null,
    templateName: doc.templateName ?? null,
    timestamp: doc.timestamp,
    createdAt: doc.createdAt,
  };
}

export class MongoWhatsappRepository implements WhatsappRepositoryPort {
  async findOrCreateConversation(
    input: FindOrCreateConversationInput,
  ): Promise<WhatsappConversation> {
    const filter = {
      businessPhoneNumberId: input.businessPhoneNumberId,
      customerAddress: input.customerAddress,
    };

    try {
      const doc = await WhatsappConversationModel.findOneAndUpdate(
        filter,
        {
          $setOnInsert: {
            businessPhoneNumberId: input.businessPhoneNumberId,
            customerAddress: input.customerAddress,
            customerPhone: input.customerPhone,
            customerName: input.customerName,
          },
        },
        { upsert: true, new: true },
      ).lean();

      if (doc) return toConversation(doc);
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
    }

    const existing = await WhatsappConversationModel.findOne(filter).lean();
    if (!existing) {
      throw new Error('Failed to load or create WhatsApp conversation');
    }
    return toConversation(existing);
  }

  async insertInboundMessageIfNew(
    input: InsertInboundMessageInput,
  ): Promise<{ message: WhatsappMessage; created: boolean }> {
    const conversationObjectId = new Types.ObjectId(input.conversationId);
    try {
      const createdDoc = await WhatsappMessageModel.create({
        conversationId: conversationObjectId,
        businessPhoneNumberId: input.businessPhoneNumberId,
        direction: 'INBOUND',
        type: input.type,
        text: input.text,
        status: 'delivered',
        providerMessageId: input.providerMessageId,
        wamid: input.wamid,
        providerDeliveryId: input.providerDeliveryId,
        replyToWamid: input.replyToWamid,
        mediaMeta: input.mediaMeta,
        timestamp: input.timestamp,
      });
      return {
        message: toMessage(createdDoc.toObject()),
        created: true,
      };
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;

      const orClauses: Array<Record<string, string>> = [];
      if (input.wamid) orClauses.push({ wamid: input.wamid });
      if (input.providerMessageId) orClauses.push({ providerMessageId: input.providerMessageId });

      const existing =
        orClauses.length > 0
          ? await WhatsappMessageModel.findOne({ $or: orClauses }).lean()
          : null;
      if (!existing) throw err;
      return { message: toMessage(existing), created: false };
    }
  }

  async updateConversationOnInbound(input: UpdateConversationOnInboundInput): Promise<void> {
    const id = new Types.ObjectId(input.conversationId);
    const current = await WhatsappConversationModel.findById(id).lean();
    if (!current) return;

    const update: Record<string, unknown> = { status: 'OPEN' };
    if (input.customerName && input.customerName.trim()) {
      update['customerName'] = input.customerName.trim();
    }
    if (!current.lastInboundAt || input.messageAt >= current.lastInboundAt) {
      update['lastInboundAt'] = input.messageAt;
    }
    if (!current.lastMessageAt || input.messageAt >= current.lastMessageAt) {
      update['lastMessageText'] = input.messageText;
      update['lastMessageType'] = input.messageType;
      update['lastMessageDirection'] = 'INBOUND';
      update['lastMessageStatus'] = 'delivered';
      update['lastMessageAt'] = input.messageAt;
    }

    if (Object.keys(update).length > 0) {
      await WhatsappConversationModel.updateOne({ _id: id }, { $set: update });
    }
  }

  async recordWebhookDeliveryIfNew(input: {
    deliveryId: string;
    eventType: string;
    receivedAt: Date;
  }): Promise<boolean> {
    try {
      await WhatsappWebhookDeliveryModel.create({
        deliveryId: input.deliveryId,
        eventType: input.eventType,
        receivedAt: input.receivedAt,
      });
      return true;
    } catch (err) {
      if (isDuplicateKeyError(err)) return false;
      throw err;
    }
  }

  async findConversationById(id: string): Promise<WhatsappConversation | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    const doc = await WhatsappConversationModel.findById(id).lean();
    return doc ? toConversation(doc) : null;
  }

  async listConversations(input: {
    page: number;
    pageSize: number;
    search?: string | undefined;
    allowedCustomerAddresses?: string[] | undefined;
    excludedCustomerAddresses?: string[] | undefined;
    status?: 'OPEN' | 'RESOLVED' | 'ALL' | undefined;
  }): Promise<{ items: WhatsappConversation[]; total: number }> {
    // A chat room opened but never written to is not an inbox entry yet.
    const filter: Record<string, unknown> = { lastMessageAt: { $ne: null } };
    if (input.status === 'OPEN') filter['status'] = { $ne: 'RESOLVED' };
    if (input.status === 'RESOLVED') filter['status'] = 'RESOLVED';
    if (input.allowedCustomerAddresses !== undefined) {
      if (input.allowedCustomerAddresses.length === 0) {
        return { items: [], total: 0 };
      }
      filter['customerAddress'] = { $in: input.allowedCustomerAddresses };
    } else if (input.excludedCustomerAddresses?.length) {
      filter['customerAddress'] = { $nin: input.excludedCustomerAddresses };
    }

    const q = input.search?.trim();
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter['$or'] = [
        { customerName: rx },
        { customerPhone: rx },
        { customerAddress: rx },
        { lastMessageText: rx },
      ];
    }

    const skip = (input.page - 1) * input.pageSize;
    const [docs, total] = await Promise.all([
      WhatsappConversationModel.find(filter)
        .sort({ lastMessageAt: -1, _id: -1 })
        .skip(skip)
        .limit(input.pageSize)
        .lean(),
      WhatsappConversationModel.countDocuments(filter),
    ]);

    return { items: docs.map(toConversation), total };
  }

  async findConversationByAddress(input: {
    businessPhoneNumberId: string;
    customerAddress: string;
  }): Promise<WhatsappConversation | null> {
    const doc = await WhatsappConversationModel.findOne({
      businessPhoneNumberId: input.businessPhoneNumberId,
      customerAddress: input.customerAddress,
    }).lean();
    return doc ? toConversation(doc) : null;
  }

  async findLatestConversationByAddress(
    customerAddress: string,
  ): Promise<WhatsappConversation | null> {
    const doc = await WhatsappConversationModel.findOne({
      customerAddress,
      lastMessageAt: { $ne: null },
    })
      .sort({ lastMessageAt: -1 })
      .lean();
    return doc ? toConversation(doc) : null;
  }

  async setConversationStatus(
    conversationId: string,
    status: 'OPEN' | 'RESOLVED',
  ): Promise<void> {
    if (!Types.ObjectId.isValid(conversationId)) return;
    await WhatsappConversationModel.updateOne({ _id: conversationId }, { $set: { status } });
  }

  async findMessageById(messageId: string): Promise<WhatsappMessage | null> {
    if (!Types.ObjectId.isValid(messageId)) return null;
    const doc = await WhatsappMessageModel.findById(messageId).lean();
    return doc ? toMessage(doc) : null;
  }

  async listMessages(input: {
    conversationId: string;
    page: number;
    pageSize: number;
    before?: string | undefined;
  }): Promise<{ items: WhatsappMessage[]; total: number }> {
    const conversationObjectId = new Types.ObjectId(input.conversationId);
    const baseFilter = { conversationId: conversationObjectId };
    const total = await WhatsappMessageModel.countDocuments(baseFilter);

    if (input.before && Types.ObjectId.isValid(input.before)) {
      const anchor = await WhatsappMessageModel.findOne({
        _id: new Types.ObjectId(input.before),
        conversationId: conversationObjectId,
      })
        .select('_id timestamp')
        .lean();

      if (!anchor) {
        return { items: [], total };
      }

      const docs = await WhatsappMessageModel.find({
        conversationId: conversationObjectId,
        $or: [
          { timestamp: { $lt: anchor.timestamp } },
          { timestamp: anchor.timestamp, _id: { $lt: anchor._id } },
        ],
      })
        .sort({ timestamp: -1, _id: -1 })
        .limit(input.pageSize)
        .lean();

      return { items: docs.reverse().map(toMessage), total };
    }

    const skip = (input.page - 1) * input.pageSize;
    const docs = await WhatsappMessageModel.find(baseFilter)
      .sort({ timestamp: -1, _id: -1 })
      .skip(skip)
      .limit(input.pageSize)
      .lean();

    // Return oldest-to-newest within the requested page for chronological rendering.
    return { items: docs.reverse().map(toMessage), total };
  }

  async findLatestMessage(conversationId: string): Promise<WhatsappMessage | null> {
    if (!Types.ObjectId.isValid(conversationId)) return null;
    const doc = await WhatsappMessageModel.findOne({
      conversationId: new Types.ObjectId(conversationId),
    })
      .sort({ timestamp: -1, _id: -1 })
      .lean();
    return doc ? toMessage(doc) : null;
  }

  async findMessageInConversation(
    conversationId: string,
    messageId: string,
  ): Promise<WhatsappMessage | null> {
    if (!Types.ObjectId.isValid(conversationId) || !Types.ObjectId.isValid(messageId)) {
      return null;
    }
    const doc = await WhatsappMessageModel.findOne({
      _id: new Types.ObjectId(messageId),
      conversationId: new Types.ObjectId(conversationId),
    }).lean();
    return doc ? toMessage(doc) : null;
  }

  async upsertReadState(input: {
    conversationId: string;
    userId: string;
    lastReadMessageId: string | null;
    lastReadAt: Date;
  }): Promise<WhatsappReadState> {
    const convId = new Types.ObjectId(input.conversationId);
    const userId = new Types.ObjectId(input.userId);
    const existing = await WhatsappReadStateModel.findOne({ conversationId: convId, userId }).lean();
    if (existing && existing.lastReadAt > input.lastReadAt) {
      return {
        conversationId: input.conversationId,
        userId: input.userId,
        lastReadMessageId: existing.lastReadMessageId ? existing.lastReadMessageId.toString() : null,
        lastReadAt: existing.lastReadAt,
      };
    }

    const msgObjId =
      input.lastReadMessageId && Types.ObjectId.isValid(input.lastReadMessageId)
        ? new Types.ObjectId(input.lastReadMessageId)
        : null;

    await WhatsappReadStateModel.findOneAndUpdate(
      { conversationId: convId, userId },
      {
        $set: {
          lastReadMessageId: msgObjId,
          lastReadAt: input.lastReadAt,
        },
      },
      { upsert: true, new: true },
    );

    return {
      conversationId: input.conversationId,
      userId: input.userId,
      lastReadMessageId: msgObjId ? msgObjId.toString() : null,
      lastReadAt: input.lastReadAt,
    };
  }

  async countUnreadByConversation(
    userId: string,
    conversationIds: string[],
  ): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    if (!Types.ObjectId.isValid(userId) || conversationIds.length === 0) return counts;

    const validIds = conversationIds.filter((id) => Types.ObjectId.isValid(id));
    if (validIds.length === 0) return counts;

    const convObjectIds = validIds.map((id) => new Types.ObjectId(id));
    const readStates = await WhatsappReadStateModel.find({
      userId: new Types.ObjectId(userId),
      conversationId: { $in: convObjectIds },
    }).lean();

    const readAtByConv = new Map<string, Date>();
    for (const rs of readStates) {
      readAtByConv.set(rs.conversationId.toString(), rs.lastReadAt);
    }

    await Promise.all(
      validIds.map(async (convId) => {
        const lastReadAt = readAtByConv.get(convId);
        const filter: Record<string, unknown> = {
          conversationId: new Types.ObjectId(convId),
          direction: 'INBOUND',
        };
        if (lastReadAt) {
          filter['timestamp'] = { $gt: lastReadAt };
        }
        const count = await WhatsappMessageModel.countDocuments(filter);
        counts.set(convId, count);
      }),
    );

    return counts;
  }

  async reserveOutboundMessage(
    input: ReserveOutboundMessageInput,
  ): Promise<{ message: WhatsappMessage; created: boolean }> {
    const conversationObjectId = new Types.ObjectId(input.conversationId);
    const senderObjectId = Types.ObjectId.isValid(input.senderUserId)
      ? new Types.ObjectId(input.senderUserId)
      : null;

    try {
      const doc = await WhatsappMessageModel.create({
        conversationId: conversationObjectId,
        businessPhoneNumberId: input.businessPhoneNumberId,
        direction: 'OUTBOUND',
        type: input.templateName ? 'template' : 'text',
        text: input.text,
        templateName: input.templateName ?? null,
        status: 'pending',
        providerMessageId: null,
        wamid: null,
        providerDeliveryId: null,
        senderUserId: senderObjectId,
        clientRequestId: input.clientRequestId,
        errorCode: null,
        errorMessage: null,
        replyToWamid: null,
        mediaMeta: null,
        timestamp: input.timestamp,
      });
      return { message: toMessage(doc.toObject()), created: true };
    } catch (err) {
      if (!isDuplicateKeyError(err)) throw err;
      const existing = await WhatsappMessageModel.findOne({
        conversationId: conversationObjectId,
        clientRequestId: input.clientRequestId,
      }).lean();
      if (!existing) throw err;
      return { message: toMessage(existing), created: false };
    }
  }

  async markOutboundAccepted(input: {
    messageId: string;
    wamid: string | null;
    providerMessageId: string | null;
  }): Promise<WhatsappMessage> {
    const id = new Types.ObjectId(input.messageId);
    const current = await WhatsappMessageModel.findById(id).lean();
    if (!current) throw new Error('Outbound WhatsApp message not found');

    let nextStatus = nextMonotonicStatus(current.status, 'sent');
    let errorCode: string | null = null;
    let errorMessage: string | null = null;

    // Consume any early webhook receipt(s) that arrived before POST /messages returned.
    const keys: string[] = [];
    if (input.wamid) keys.push(`wamid:${input.wamid}`);
    if (input.providerMessageId) keys.push(`mid:${input.providerMessageId}`);
    if (keys.length > 0) {
      const pending = await WhatsappPendingReceiptModel.find({
        providerKey: { $in: keys },
      }).lean();
      for (const receipt of pending) {
        const candidate = nextMonotonicStatus(nextStatus, receipt.status);
        if (candidate !== nextStatus) {
          nextStatus = candidate;
          if (candidate === 'failed') {
            errorCode = receipt.errorCode;
            errorMessage = receipt.errorMessage;
          } else {
            errorCode = null;
            errorMessage = null;
          }
        }
      }
      if (pending.length > 0) {
        await WhatsappPendingReceiptModel.deleteMany({ providerKey: { $in: keys } });
      }
    }

    const updated = await WhatsappMessageModel.findByIdAndUpdate(
      id,
      {
        $set: {
          status: nextStatus,
          wamid: input.wamid ?? current.wamid,
          providerMessageId: input.providerMessageId ?? current.providerMessageId,
          errorCode,
          errorMessage,
        },
      },
      { new: true },
    ).lean();
    if (!updated) throw new Error('Outbound WhatsApp message not found');

    const conv = await WhatsappConversationModel.findById(updated.conversationId).lean();
    if (conv && (!conv.lastMessageAt || updated.timestamp >= conv.lastMessageAt)) {
      await WhatsappConversationModel.updateOne(
        { _id: updated.conversationId },
        {
          $set: {
            lastMessageText: updated.text,
            lastMessageType: updated.type,
            lastMessageDirection: 'OUTBOUND',
            lastMessageStatus: updated.status,
            lastMessageAt: updated.timestamp,
          },
        },
      );
    }

    return toMessage(updated);
  }

  async markOutboundFailed(input: {
    messageId: string;
    errorCode: string;
    errorMessage: string;
  }): Promise<WhatsappMessage> {
    const id = new Types.ObjectId(input.messageId);
    const updated = await WhatsappMessageModel.findByIdAndUpdate(
      id,
      {
        $set: {
          status: 'failed',
          errorCode: input.errorCode,
          errorMessage: input.errorMessage,
        },
      },
      { new: true },
    ).lean();
    if (!updated) throw new Error('Outbound WhatsApp message not found');
    return toMessage(updated);
  }

  async markOutboundUncertain(input: {
    messageId: string;
    errorCode: string;
    errorMessage: string;
  }): Promise<WhatsappMessage> {
    const id = new Types.ObjectId(input.messageId);
    const updated = await WhatsappMessageModel.findByIdAndUpdate(
      id,
      {
        $set: {
          status: 'uncertain',
          errorCode: input.errorCode,
          errorMessage: input.errorMessage,
        },
      },
      { new: true },
    ).lean();
    if (!updated) throw new Error('Outbound WhatsApp message not found');

    const conv = await WhatsappConversationModel.findById(updated.conversationId).lean();
    if (conv && (!conv.lastMessageAt || updated.timestamp >= conv.lastMessageAt)) {
      await WhatsappConversationModel.updateOne(
        { _id: updated.conversationId },
        {
          $set: {
            lastMessageText: updated.text,
            lastMessageType: updated.type,
            lastMessageDirection: 'OUTBOUND',
            lastMessageStatus: 'uncertain',
            lastMessageAt: updated.timestamp,
          },
        },
      );
    }

    return toMessage(updated);
  }

  async applyStatusReceipt(input: {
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
  }> {
    const orClauses: Array<Record<string, string>> = [];
    if (input.wamid) orClauses.push({ wamid: input.wamid });
    if (input.providerMessageId) orClauses.push({ providerMessageId: input.providerMessageId });
    if (orClauses.length === 0) return { matched: false, updated: false };

    const msg = await WhatsappMessageModel.findOne({ $or: orClauses }).lean();
    if (!msg) {
      // Buffer early receipt in case POST /messages response has not committed yet (TTL 1h).
      const keys: string[] = [];
      if (input.wamid) keys.push(`wamid:${input.wamid}`);
      if (input.providerMessageId) keys.push(`mid:${input.providerMessageId}`);
      for (const key of keys) {
        const existing = await WhatsappPendingReceiptModel.findOne({ providerKey: key }).lean();
        const nextStatus = existing
          ? nextMonotonicStatus(existing.status, input.status)
          : input.status;
        if (
          nextStatus === 'sent' ||
          nextStatus === 'delivered' ||
          nextStatus === 'read' ||
          nextStatus === 'failed'
        ) {
          await WhatsappPendingReceiptModel.findOneAndUpdate(
            { providerKey: key },
            {
              $set: {
                status: nextStatus,
                errorCode: nextStatus === 'failed' ? input.errorCode : null,
                errorMessage: nextStatus === 'failed' ? input.errorMessage : null,
                receivedAt: input.timestamp,
              },
            },
            { upsert: true },
          );
        }
      }
      return { matched: false, updated: false };
    }

    const nextStatus = nextMonotonicStatus(msg.status, input.status);
    if (nextStatus === msg.status) {
      return { matched: true, updated: false };
    }

    await WhatsappMessageModel.updateOne(
      { _id: msg._id },
      {
        $set: {
          status: nextStatus,
          ...(nextStatus === 'failed'
            ? { errorCode: input.errorCode, errorMessage: input.errorMessage }
            : { errorCode: null, errorMessage: null }),
        },
      },
    );

    const latest = await WhatsappMessageModel.findOne({ conversationId: msg.conversationId })
      .sort({ timestamp: -1, _id: -1 })
      .select('_id')
      .lean();
    if (latest && latest._id.equals(msg._id)) {
      await WhatsappConversationModel.updateOne(
        { _id: msg.conversationId },
        { $set: { lastMessageStatus: nextStatus } },
      );
    }

    return {
      matched: true,
      updated: true,
      conversationId: msg.conversationId.toString(),
      messageId: msg._id.toString(),
    };
  }
}
