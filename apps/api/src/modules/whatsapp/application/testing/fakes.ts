import { normalizePhoneInput } from '@vastu/contracts';
import type { WaAgentMedia, WaAgentTemplate } from '@/shared/whatsapp/waAgentClient.js';
import {
  nextMonotonicStatus,
  type WhatsappConversation,
  type WhatsappMessage,
} from '../../domain/conversation.entity.js';
import type {
  CrmContactRecord,
  FindOrCreateConversationInput,
  InsertInboundMessageInput,
  ReserveOutboundMessageInput,
  UpdateConversationOnInboundInput,
  WhatsappCrmContactsPort,
  WhatsappMessengerPort,
  WhatsappReadState,
  WhatsappRepositoryPort,
} from '../../domain/whatsapp.repository.port.js';

export class FakeWhatsappMessenger implements WhatsappMessengerPort {
  configured = true;
  calls: Array<{ to: string; body: string; idempotencyKey: string }> = [];
  nextSend:
    | ((input: {
        to: string;
        body: string;
        idempotencyKey: string;
      }) => Promise<{ wamid: string | null; messageId: string | null; deduplicated: boolean }>)
    | null = null;
  nextLookup:
    | ((id: string) => Promise<{
        id: string | null;
        message_id: string;
        status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
      }>)
    | null = null;
  private seq = 1;

  async sendText(input: {
    to: string;
    body: string;
    idempotencyKey: string;
  }): Promise<{ wamid: string | null; messageId: string | null; deduplicated: boolean }> {
    this.calls.push(input);
    if (this.nextSend) {
      return this.nextSend(input);
    }
    const n = this.seq++;
    return {
      wamid: `wamid.out_${n}`,
      messageId: `wa_msg_${n}`,
      deduplicated: false,
    };
  }

  templates: WaAgentTemplate[] = [];
  templateCalls: Array<{
    to: string;
    templateId: string;
    variables: Record<string, string>;
    headerMediaLink?: string | undefined;
    idempotencyKey: string;
  }> = [];
  nextTemplateSend: (() => Promise<{
    wamid: string | null;
    messageId: string | null;
    deduplicated: boolean;
  }>) | null = null;
  nextMedia: (() => Promise<WaAgentMedia>) | null = null;

  async listTemplates(): Promise<WaAgentTemplate[]> {
    return this.templates;
  }

  async sendTemplate(input: {
    to: string;
    templateId: string;
    variables: Record<string, string>;
    headerMediaLink?: string | undefined;
    idempotencyKey: string;
  }): Promise<{ wamid: string | null; messageId: string | null; deduplicated: boolean }> {
    this.templateCalls.push(input);
    if (this.nextTemplateSend) return this.nextTemplateSend();
    const n = this.seq++;
    return { wamid: `wamid.tpl_${n}`, messageId: `wa_tpl_${n}`, deduplicated: false };
  }

  async fetchMedia(): Promise<WaAgentMedia> {
    if (this.nextMedia) return this.nextMedia();
    throw new Error('no media configured');
  }

  async fetchTemplateHeader(): Promise<WaAgentMedia> {
    if (this.nextMedia) return this.nextMedia();
    throw new Error('no media configured');
  }

  async getMessage(id: string): Promise<{
    id: string | null;
    message_id: string;
    status: 'queued' | 'sent' | 'delivered' | 'read' | 'failed';
  }> {
    if (this.nextLookup) return this.nextLookup(id);
    return { id, message_id: id, status: 'sent' };
  }
}

export class FakeCrmContacts implements WhatsappCrmContactsPort {
  readonly leads: CrmContactRecord[] = [];

  async findContactsByPhones(phones: string[]): Promise<CrmContactRecord[]> {
    const wanted = new Set(phones.map(normalizePhoneInput).filter(Boolean));
    return this.leads.filter((l) => numbersOf(l).some((n) => wanted.has(normalizePhoneInput(n))));
  }

  async findContactPhones(filter: {
    ownerId?: string | null | undefined;
    ownedOnly?: boolean | undefined;
  }): Promise<string[]> {
    const picked = this.leads.filter((l) =>
      filter.ownerId !== undefined
        ? l.assignedToId === filter.ownerId
        : !filter.ownedOnly || l.assignedToId !== null,
    );
    return [...new Set(picked.flatMap(numbersOf))];
  }
}

const numbersOf = (l: CrmContactRecord): string[] => [
  l.phone,
  ...(l.altPhone ? [l.altPhone] : []),
  ...(l.otherPhones ?? []).map((p) => p.phone),
];

export class FakeWhatsappRepository implements WhatsappRepositoryPort {
  readonly conversations = new Map<string, WhatsappConversation>();
  readonly messages: WhatsappMessage[] = [];
  readonly deliveries = new Set<string>();
  readonly readStates = new Map<string, WhatsappReadState>();
  readonly pendingReceipts = new Map<
    string,
    {
      status: 'sent' | 'delivered' | 'read' | 'failed';
      errorCode: string | null;
      errorMessage: string | null;
    }
  >();
  private seq = 1;

  async findOrCreateConversation(
    input: FindOrCreateConversationInput,
  ): Promise<WhatsappConversation> {
    for (const c of this.conversations.values()) {
      if (
        c.businessPhoneNumberId === input.businessPhoneNumberId &&
        c.customerAddress === input.customerAddress
      ) {
        return { ...c };
      }
    }
    const now = new Date();
    const created: WhatsappConversation = {
      id: `conv_${this.seq++}`,
      businessPhoneNumberId: input.businessPhoneNumberId,
      customerAddress: input.customerAddress,
      customerPhone: input.customerPhone,
      customerName: input.customerName,
      lastMessageText: null,
      lastMessageType: null,
      lastMessageDirection: null,
      lastMessageStatus: null,
      lastMessageAt: null,
      lastInboundAt: null,
      status: 'OPEN',
      createdAt: now,
      updatedAt: now,
    };
    this.conversations.set(created.id, created);
    return { ...created };
  }

  async insertInboundMessageIfNew(
    input: InsertInboundMessageInput,
  ): Promise<{ message: WhatsappMessage; created: boolean }> {
    const existing = this.messages.find(
      (m) =>
        (input.wamid && m.wamid === input.wamid) ||
        (input.providerMessageId && m.providerMessageId === input.providerMessageId),
    );
    if (existing) {
      return { message: { ...existing }, created: false };
    }
    const created: WhatsappMessage = {
      id: `msg_${this.seq++}`,
      conversationId: input.conversationId,
      businessPhoneNumberId: input.businessPhoneNumberId,
      direction: 'INBOUND',
      type: input.type,
      text: input.text,
      status: 'delivered',
      providerMessageId: input.providerMessageId,
      wamid: input.wamid,
      providerDeliveryId: input.providerDeliveryId,
      senderUserId: null,
      clientRequestId: null,
      errorCode: null,
      errorMessage: null,
      replyToWamid: input.replyToWamid,
      mediaMeta: input.mediaMeta,
      templateName: null,
      timestamp: input.timestamp,
      createdAt: new Date(),
    };
    this.messages.push(created);
    return { message: { ...created }, created: true };
  }

  async updateConversationOnInbound(input: UpdateConversationOnInboundInput): Promise<void> {
    const current = this.conversations.get(input.conversationId);
    if (!current) return;
    current.status = 'OPEN';
    if (input.customerName && input.customerName.trim()) {
      current.customerName = input.customerName.trim();
    }
    if (!current.lastInboundAt || input.messageAt >= current.lastInboundAt) {
      current.lastInboundAt = input.messageAt;
    }
    if (!current.lastMessageAt || input.messageAt >= current.lastMessageAt) {
      current.lastMessageText = input.messageText;
      current.lastMessageType = input.messageType;
      current.lastMessageDirection = 'INBOUND';
      current.lastMessageStatus = 'delivered';
      current.lastMessageAt = input.messageAt;
    }
    current.updatedAt = new Date();
  }

  async recordWebhookDeliveryIfNew(input: {
    deliveryId: string;
    eventType: string;
    receivedAt: Date;
  }): Promise<boolean> {
    if (this.deliveries.has(input.deliveryId)) return false;
    this.deliveries.add(input.deliveryId);
    return true;
  }

  async findConversationByAddress(input: {
    businessPhoneNumberId: string;
    customerAddress: string;
  }): Promise<WhatsappConversation | null> {
    for (const c of this.conversations.values()) {
      if (
        c.businessPhoneNumberId === input.businessPhoneNumberId &&
        c.customerAddress === input.customerAddress
      ) {
        return { ...c };
      }
    }
    return null;
  }

  async findLatestConversationByAddress(
    customerAddress: string,
  ): Promise<WhatsappConversation | null> {
    const [latest] = [...this.conversations.values()]
      .filter((c) => c.customerAddress === customerAddress && c.lastMessageAt)
      .sort((a, b) => b.lastMessageAt!.getTime() - a.lastMessageAt!.getTime());
    return latest ? { ...latest } : null;
  }

  async setConversationStatus(id: string, status: 'OPEN' | 'RESOLVED'): Promise<void> {
    const c = this.conversations.get(id);
    if (c) c.status = status;
  }

  async findMessageById(id: string): Promise<WhatsappMessage | null> {
    const m = this.messages.find((x) => x.id === id);
    return m ? { ...m } : null;
  }

  async findConversationById(id: string): Promise<WhatsappConversation | null> {
    const c = this.conversations.get(id);
    return c ? { ...c } : null;
  }

  async listConversations(input: {
    page: number;
    pageSize: number;
    search?: string | undefined;
    allowedCustomerAddresses?: string[] | undefined;
    excludedCustomerAddresses?: string[] | undefined;
    status?: 'OPEN' | 'RESOLVED' | 'ALL' | undefined;
  }): Promise<{ items: WhatsappConversation[]; total: number }> {
    const allowedSet =
      input.allowedCustomerAddresses !== undefined
        ? new Set(input.allowedCustomerAddresses)
        : null;
    const q = input.search?.trim().toLowerCase() ?? '';
    const matched = [...this.conversations.values()]
      .filter((c) => {
        if (!c.lastMessageAt) return false;
        if (allowedSet && !allowedSet.has(c.customerAddress)) return false;
        if (input.excludedCustomerAddresses?.includes(c.customerAddress)) return false;
        if (input.status === 'OPEN' && c.status === 'RESOLVED') return false;
        if (input.status === 'RESOLVED' && c.status !== 'RESOLVED') return false;
        if (!q) return true;
        return (
          (c.customerName?.toLowerCase().includes(q) ?? false) ||
          (c.customerPhone?.toLowerCase().includes(q) ?? false) ||
          c.customerAddress.toLowerCase().includes(q) ||
          (c.lastMessageText?.toLowerCase().includes(q) ?? false)
        );
      })
      .sort((a, b) => (b.lastMessageAt?.getTime() ?? 0) - (a.lastMessageAt?.getTime() ?? 0));

    const start = (input.page - 1) * input.pageSize;
    return {
      items: matched.slice(start, start + input.pageSize).map((c) => ({ ...c })),
      total: matched.length,
    };
  }

  async listMessages(input: {
    conversationId: string;
    page: number;
    pageSize: number;
    before?: string | undefined;
  }): Promise<{ items: WhatsappMessage[]; total: number }> {
    const all = this.messages
      .filter((m) => m.conversationId === input.conversationId)
      .sort(
        (a, b) =>
          b.timestamp.getTime() - a.timestamp.getTime() || b.id.localeCompare(a.id),
      );

    if (input.before) {
      const anchor = all.find((m) => m.id === input.before);
      if (!anchor) return { items: [], total: all.length };
      const older = all.filter(
        (m) =>
          m.timestamp.getTime() < anchor.timestamp.getTime() ||
          (m.timestamp.getTime() === anchor.timestamp.getTime() &&
            m.id.localeCompare(anchor.id) < 0),
      );
      return {
        items: older
          .slice(0, input.pageSize)
          .reverse()
          .map((m) => ({ ...m })),
        total: all.length,
      };
    }

    const start = (input.page - 1) * input.pageSize;
    return {
      items: all
        .slice(start, start + input.pageSize)
        .reverse()
        .map((m) => ({ ...m })),
      total: all.length,
    };
  }

  async findLatestMessage(conversationId: string): Promise<WhatsappMessage | null> {
    const sorted = this.messages
      .filter((m) => m.conversationId === conversationId)
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime());
    return sorted[0] ? { ...sorted[0] } : null;
  }

  async findMessageInConversation(
    conversationId: string,
    messageId: string,
  ): Promise<WhatsappMessage | null> {
    const found = this.messages.find(
      (m) => m.conversationId === conversationId && m.id === messageId,
    );
    return found ? { ...found } : null;
  }

  async upsertReadState(input: {
    conversationId: string;
    userId: string;
    lastReadMessageId: string | null;
    lastReadAt: Date;
  }): Promise<WhatsappReadState> {
    const key = `${input.conversationId}:${input.userId}`;
    const existing = this.readStates.get(key);
    if (existing && existing.lastReadAt > input.lastReadAt) {
      return { ...existing };
    }
    const next: WhatsappReadState = { ...input };
    this.readStates.set(key, next);
    return { ...next };
  }

  async countUnreadByConversation(
    userId: string,
    conversationIds: string[],
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();
    for (const convId of conversationIds) {
      const rs = this.readStates.get(`${convId}:${userId}`);
      const count = this.messages.filter(
        (m) =>
          m.conversationId === convId &&
          m.direction === 'INBOUND' &&
          (!rs || m.timestamp > rs.lastReadAt),
      ).length;
      result.set(convId, count);
    }
    return result;
  }

  async reserveOutboundMessage(
    input: ReserveOutboundMessageInput,
  ): Promise<{ message: WhatsappMessage; created: boolean }> {
    const existing = this.messages.find(
      (m) =>
        m.conversationId === input.conversationId &&
        m.clientRequestId === input.clientRequestId,
    );
    if (existing) {
      return { message: { ...existing }, created: false };
    }
    const created: WhatsappMessage = {
      id: `msg_${this.seq++}`,
      conversationId: input.conversationId,
      businessPhoneNumberId: input.businessPhoneNumberId,
      direction: 'OUTBOUND',
      type: input.templateName ? 'template' : 'text',
      text: input.text,
      status: 'pending',
      providerMessageId: null,
      wamid: null,
      providerDeliveryId: null,
      senderUserId: input.senderUserId,
      clientRequestId: input.clientRequestId,
      errorCode: null,
      errorMessage: null,
      replyToWamid: null,
      mediaMeta: null,
      templateName: input.templateName ?? null,
      timestamp: input.timestamp,
      createdAt: new Date(),
    };
    this.messages.push(created);
    return { message: { ...created }, created: true };
  }

  async markOutboundAccepted(input: {
    messageId: string;
    wamid: string | null;
    providerMessageId: string | null;
  }): Promise<WhatsappMessage> {
    const msg = this.messages.find((m) => m.id === input.messageId);
    if (!msg) throw new Error('Message not found');

    let nextStatus = nextMonotonicStatus(msg.status, 'sent');
    let errorCode: string | null = null;
    let errorMessage: string | null = null;

    const keys: string[] = [];
    if (input.wamid) keys.push(`wamid:${input.wamid}`);
    if (input.providerMessageId) keys.push(`mid:${input.providerMessageId}`);
    for (const key of keys) {
      const pending = this.pendingReceipts.get(key);
      if (pending) {
        const candidate = nextMonotonicStatus(nextStatus, pending.status);
        if (candidate !== nextStatus) {
          nextStatus = candidate;
          if (candidate === 'failed') {
            errorCode = pending.errorCode;
            errorMessage = pending.errorMessage;
          } else {
            errorCode = null;
            errorMessage = null;
          }
        }
        this.pendingReceipts.delete(key);
      }
    }

    msg.status = nextStatus;
    msg.wamid = input.wamid ?? msg.wamid;
    msg.providerMessageId = input.providerMessageId ?? msg.providerMessageId;
    msg.errorCode = errorCode;
    msg.errorMessage = errorMessage;

    const conv = this.conversations.get(msg.conversationId);
    if (conv && (!conv.lastMessageAt || msg.timestamp >= conv.lastMessageAt)) {
      conv.lastMessageText = msg.text;
      conv.lastMessageType = msg.type;
      conv.lastMessageDirection = 'OUTBOUND';
      conv.lastMessageStatus = msg.status;
      conv.lastMessageAt = msg.timestamp;
    }
    return { ...msg };
  }

  async markOutboundFailed(input: {
    messageId: string;
    errorCode: string;
    errorMessage: string;
  }): Promise<WhatsappMessage> {
    const msg = this.messages.find((m) => m.id === input.messageId);
    if (!msg) throw new Error('Message not found');
    msg.status = 'failed';
    msg.errorCode = input.errorCode;
    msg.errorMessage = input.errorMessage;
    return { ...msg };
  }

  async markOutboundUncertain(input: {
    messageId: string;
    errorCode: string;
    errorMessage: string;
  }): Promise<WhatsappMessage> {
    const msg = this.messages.find((m) => m.id === input.messageId);
    if (!msg) throw new Error('Message not found');
    msg.status = 'uncertain';
    msg.errorCode = input.errorCode;
    msg.errorMessage = input.errorMessage;

    const conv = this.conversations.get(msg.conversationId);
    if (conv && (!conv.lastMessageAt || msg.timestamp >= conv.lastMessageAt)) {
      conv.lastMessageText = msg.text;
      conv.lastMessageType = msg.type;
      conv.lastMessageDirection = 'OUTBOUND';
      conv.lastMessageStatus = 'uncertain';
      conv.lastMessageAt = msg.timestamp;
    }
    return { ...msg };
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
    const msg = this.messages.find(
      (m) =>
        (input.wamid && m.wamid === input.wamid) ||
        (input.providerMessageId && m.providerMessageId === input.providerMessageId),
    );
    if (!msg) {
      const keys: string[] = [];
      if (input.wamid) keys.push(`wamid:${input.wamid}`);
      if (input.providerMessageId) keys.push(`mid:${input.providerMessageId}`);
      for (const key of keys) {
        const existing = this.pendingReceipts.get(key);
        const nextStatus = existing
          ? nextMonotonicStatus(existing.status, input.status)
          : input.status;
        if (
          nextStatus === 'sent' ||
          nextStatus === 'delivered' ||
          nextStatus === 'read' ||
          nextStatus === 'failed'
        ) {
          this.pendingReceipts.set(key, {
            status: nextStatus,
            errorCode: nextStatus === 'failed' ? input.errorCode : null,
            errorMessage: nextStatus === 'failed' ? input.errorMessage : null,
          });
        }
      }
      return { matched: false, updated: false };
    }

    const nextStatus = nextMonotonicStatus(msg.status, input.status);
    if (nextStatus === msg.status) return { matched: true, updated: false };
    const ids = { conversationId: msg.conversationId, messageId: msg.id };

    msg.status = nextStatus;
    if (nextStatus === 'failed') {
      msg.errorCode = input.errorCode;
      msg.errorMessage = input.errorMessage;
    } else {
      msg.errorCode = null;
      msg.errorMessage = null;
    }

    const conv = this.conversations.get(msg.conversationId);
    const latest = [...this.messages]
      .filter((m) => m.conversationId === msg.conversationId)
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())[0];
    if (conv && latest && latest.id === msg.id) {
      conv.lastMessageStatus = nextStatus;
    }

    return { matched: true, updated: true, ...ids };
  }
}
