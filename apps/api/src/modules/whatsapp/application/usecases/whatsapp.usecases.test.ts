import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { WaAgentError } from '@/shared/whatsapp/waAgentClient.js';
import { WhatsappAccess, type WhatsappActor } from '../services/whatsappAccess.js';
import {
  FakeCrmContacts,
  FakeWhatsappMessenger,
  FakeWhatsappRepository,
} from '../testing/fakes.js';
import {
  HandleWhatsappWebhookUseCase,
  ListWhatsappConversationsUseCase,
  ListWhatsappMessagesUseCase,
  MarkWhatsappReadUseCase,
  SendWhatsappMessageUseCase,
} from './whatsapp.usecases.js';

function loadFixture<T = unknown>(name: string): T {
  const raw = readFileSync(
    new URL(`../../../../shared/whatsapp/fixtures/${name}`, import.meta.url),
    'utf8',
  );
  return JSON.parse(raw) as T;
}

const ADMIN: WhatsappActor = { id: 'admin_1', role: 'ADMIN' };
const SALES_A: WhatsappActor = { id: 'sales_a', role: 'SALES' };
const SALES_B: WhatsappActor = { id: 'sales_b', role: 'SALES' };
const SALES_LEAD: WhatsappActor = { id: 'sales_lead', role: 'SALES', isLead: true };

function makeInbound(opts: {
  id: string;
  phone: string;
  name?: string;
  text: string;
  timestamp: string;
  businessPhoneNumberId?: string;
}) {
  return {
    id: `evt_${opts.id}`,
    type: 'message.received',
    created_at: opts.timestamp,
    data: {
      message: {
        id: `m_${opts.id}`,
        wamid: `wamid.${opts.id}`,
        type: 'text',
        text: opts.text,
        timestamp: opts.timestamp,
        reply_to_wamid: null,
        location: null,
        contacts: null,
      },
      from: {
        phone: opts.phone,
        user_id: null,
        name: opts.name ?? null,
      },
      to: {
        phone_number_id: opts.businessPhoneNumberId ?? '1381511211718233',
      },
      media: null,
    },
  };
}

describe('WhatsApp inbox use cases (Steps 2 & 3)', () => {
  it('echoes challenge on webhook.test without creating conversations', async () => {
    const repo = new FakeWhatsappRepository();
    const handle = new HandleWhatsappWebhookUseCase(repo);

    const res = await handle.execute({ payload: loadFixture('webhook-test.json') });
    expect(res).toEqual({ kind: 'challenge', challenge: '9f2c6a41d3b84e07a5c1e2f3b4d5a697' });
    expect(repo.conversations.size).toBe(0);
    expect(repo.messages.length).toBe(0);
  });

  it('stores one conversation and one message, ignoring duplicate provider retries', async () => {
    const repo = new FakeWhatsappRepository();
    const contacts = new FakeCrmContacts();
    const access = new WhatsappAccess(repo, contacts);
    const handle = new HandleWhatsappWebhookUseCase(repo);
    const listConvs = new ListWhatsappConversationsUseCase(repo, access);
    const listMsgs = new ListWhatsappMessagesUseCase(repo, access);

    const inbound = loadFixture('message-received-text.json');
    const first = await handle.execute({
      payload: inbound,
      deliveryId: 'msg_in_65f1c0a2b7d4e83a9c1f0b11',
    });
    expect(first).toEqual({ kind: 'processed', eventType: 'message.received', duplicate: false });

    const retry = await handle.execute({
      payload: inbound,
      deliveryId: 'msg_in_65f1c0a2b7d4e83a9c1f0b11',
    });
    expect(retry).toEqual({ kind: 'processed', eventType: 'message.received', duplicate: true });

    const convPage = await listConvs.execute(ADMIN, { page: 1, pageSize: 20 });
    expect(convPage.total).toBe(1);
    expect(convPage.items[0]!.conversation).toMatchObject({
      businessPhoneNumberId: '1381511211718233',
      customerAddress: '+919876543210',
      customerPhone: '+919876543210',
      customerName: 'Test Customer',
    });
    expect(convPage.items[0]!.unreadCount).toBe(1);

    const msgPage = await listMsgs.execute(ADMIN, {
      conversationId: convPage.items[0]!.conversation.id,
      page: 1,
      pageSize: 50,
    });
    expect(msgPage.total).toBe(1);
  });

  it('enforces CRM ownership: assigned salesperson sees thread, other salesperson cannot search or fetch by ID', async () => {
    const repo = new FakeWhatsappRepository();
    const contacts = new FakeCrmContacts();
    contacts.leads.push({
      id: 'lead_1',
      name: 'Anita Sen',
      phone: '9830011111',
      altPhone: null,
      assignedToId: SALES_A.id,
      customerId: null,
    });

    const access = new WhatsappAccess(repo, contacts);
    const handle = new HandleWhatsappWebhookUseCase(repo);
    const listConvs = new ListWhatsappConversationsUseCase(repo, access);
    const listMsgs = new ListWhatsappMessagesUseCase(repo, access);
    const markRead = new MarkWhatsappReadUseCase(repo, access);

    await handle.execute({
      payload: makeInbound({
        id: 'a1',
        phone: '+919830011111',
        name: 'Anita Sen',
        text: 'Can we visit Saturday?',
        timestamp: '2026-10-26T10:00:00.000Z',
      }),
    });

    // Salesperson A sees it in list and search and can open messages
    const listA = await listConvs.execute(SALES_A, { page: 1, pageSize: 20, search: 'Anita' });
    expect(listA.total).toBe(1);
    expect(listA.items[0]!.match).toMatchObject({
      contactMatchStatus: 'MATCHED',
      leadId: 'lead_1',
    });
    const convId = listA.items[0]!.conversation.id;

    const msgsA = await listMsgs.execute(SALES_A, { conversationId: convId, page: 1, pageSize: 20 });
    expect(msgsA.total).toBe(1);

    // Salesperson B cannot find it in list or search, and gets 404 by ID on messages and mark-read
    const listB = await listConvs.execute(SALES_B, { page: 1, pageSize: 20, search: '9830011111' });
    expect(listB.total).toBe(0);
    expect(listB.items).toHaveLength(0);

    await expect(
      listMsgs.execute(SALES_B, { conversationId: convId, page: 1, pageSize: 20 }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });

    await expect(
      markRead.execute(SALES_B, { conversationId: convId }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });

  it('routes unmatched and ambiguous contacts to Admin and the Sales leader only', async () => {
    const repo = new FakeWhatsappRepository();
    const contacts = new FakeCrmContacts();
    // Ambiguous: two leads share 9830022222 (one primary, one altPhone)
    contacts.leads.push(
      {
        id: 'lead_amb_1',
        name: 'Lead One',
        phone: '9830022222',
        altPhone: null,
        assignedToId: SALES_A.id,
        customerId: null,
      },
      {
        id: 'lead_amb_2',
        name: 'Lead Two',
        phone: '9830099999',
        altPhone: '9830022222',
        assignedToId: SALES_B.id,
        customerId: null,
      },
    );

    const access = new WhatsappAccess(repo, contacts);
    const handle = new HandleWhatsappWebhookUseCase(repo);
    const listConvs = new ListWhatsappConversationsUseCase(repo, access);
    const listMsgs = new ListWhatsappMessagesUseCase(repo, access);

    await handle.execute({
      payload: makeInbound({
        id: 'u1',
        phone: '+919830077777',
        text: 'Unknown caller',
        timestamp: '2026-10-26T10:00:00.000Z',
      }),
    });
    await handle.execute({
      payload: makeInbound({
        id: 'amb1',
        phone: '+919830022222',
        text: 'Ambiguous caller',
        timestamp: '2026-10-26T10:01:00.000Z',
      }),
    });

    // Admin sees both with UNMATCHED and AMBIGUOUS statuses
    const adminList = await listConvs.execute(ADMIN, { page: 1, pageSize: 20 });
    expect(adminList.total).toBe(2);
    const byPhone = new Map(
      adminList.items.map((i) => [i.conversation.customerAddress, i]),
    );
    expect(byPhone.get('+919830077777')!.match.contactMatchStatus).toBe('UNMATCHED');
    expect(byPhone.get('+919830022222')!.match.contactMatchStatus).toBe('AMBIGUOUS');

    expect((await listConvs.execute(SALES_LEAD, { page: 1, pageSize: 20 })).total).toBe(2);

    // Sales people cannot see unmatched or ambiguous threads
    for (const staff of [SALES_A, SALES_B]) {
      const list = await listConvs.execute(staff, { page: 1, pageSize: 20 });
      expect(list.items).toHaveLength(0);
      for (const item of adminList.items) {
        await expect(
          listMsgs.execute(staff, {
            conversationId: item.conversation.id,
            page: 1,
            pageSize: 20,
          }),
        ).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
      }
    }
  });

  it('tracks last-read per staff member so one reading a chat leaves another unread count intact', async () => {
    const repo = new FakeWhatsappRepository();
    const contacts = new FakeCrmContacts();
    contacts.leads.push({
      id: 'lead_1',
      name: 'Anita Sen',
      phone: '9830011111',
      altPhone: null,
      assignedToId: SALES_A.id,
      customerId: null,
    });

    const access = new WhatsappAccess(repo, contacts);
    const handle = new HandleWhatsappWebhookUseCase(repo);
    const listConvs = new ListWhatsappConversationsUseCase(repo, access);
    const markRead = new MarkWhatsappReadUseCase(repo, access);

    await handle.execute({
      payload: makeInbound({
        id: 'r1',
        phone: '+919830011111',
        text: 'First message',
        timestamp: '2026-10-26T10:00:00.000Z',
      }),
    });
    await handle.execute({
      payload: makeInbound({
        id: 'r2',
        phone: '+919830011111',
        text: 'Second message',
        timestamp: '2026-10-26T10:01:00.000Z',
      }),
    });

    // Both Salesperson A and Admin start with unreadCount = 2
    const beforeA = await listConvs.execute(SALES_A, { page: 1, pageSize: 20 });
    const beforeAdmin = await listConvs.execute(ADMIN, { page: 1, pageSize: 20 });
    expect(beforeA.items[0]!.unreadCount).toBe(2);
    expect(beforeAdmin.items[0]!.unreadCount).toBe(2);

    const convId = beforeA.items[0]!.conversation.id;

    // Salesperson A marks the conversation read -> A has 0, Admin still has 2
    await markRead.execute(SALES_A, { conversationId: convId });
    const afterA = await listConvs.execute(SALES_A, { page: 1, pageSize: 20 });
    const afterAdmin = await listConvs.execute(ADMIN, { page: 1, pageSize: 20 });
    expect(afterA.items[0]!.unreadCount).toBe(0);
    expect(afterAdmin.items[0]!.unreadCount).toBe(2);

    // New inbound message arrives -> Salesperson A has 1 unread, Admin has 3 unread
    await handle.execute({
      payload: makeInbound({
        id: 'r3',
        phone: '+919830011111',
        text: 'Third message',
        timestamp: '2026-10-26T10:02:00.000Z',
      }),
    });
    expect((await listConvs.execute(SALES_A, { page: 1, pageSize: 20 })).items[0]!.unreadCount).toBe(
      1,
    );
    expect((await listConvs.execute(ADMIN, { page: 1, pageSize: 20 })).items[0]!.unreadCount).toBe(
      3,
    );
  });

  it('Step 4: double-clicking Send produces one customer message and records sender', async () => {
    const repo = new FakeWhatsappRepository();
    const contacts = new FakeCrmContacts();
    const messenger = new FakeWhatsappMessenger();
    contacts.leads.push({
      id: 'lead_1',
      name: 'Anita Sen',
      phone: '9830011111',
      altPhone: null,
      assignedToId: SALES_A.id,
      customerId: null,
    });
    const access = new WhatsappAccess(repo, contacts);
    const handle = new HandleWhatsappWebhookUseCase(repo);
    const now = new Date('2026-10-26T12:00:00.000Z');
    const send = new SendWhatsappMessageUseCase(repo, access, messenger, () => true, () => now);

    await handle.execute({
      payload: makeInbound({
        id: 's1',
        phone: '+919830011111',
        text: 'Hello',
        timestamp: '2026-10-26T10:00:00.000Z',
      }),
    });
    const [conv] = repo.conversations.values();

    const first = await send.execute(SALES_A, {
      conversationId: conv!.id,
      text: 'See you Saturday!',
      clientRequestId: 'req-double-click-1',
    });
    const second = await send.execute(SALES_A, {
      conversationId: conv!.id,
      text: 'See you Saturday!',
      clientRequestId: 'req-double-click-1',
    });

    expect(first.outcome).toBe('accepted');
    expect(second.outcome).toBe('deduplicated');
    expect(second.message.id).toBe(first.message.id);
    expect(first.message.senderUserId).toBe(SALES_A.id);
    expect(messenger.calls).toHaveLength(1);
    expect(repo.messages.filter((m) => m.direction === 'OUTBOUND')).toHaveLength(1);
  });

  it('Step 4: distinguishes confirmed failure from uncertain timeout without resending', async () => {
    const repo = new FakeWhatsappRepository();
    const contacts = new FakeCrmContacts();
    const messenger = new FakeWhatsappMessenger();
    contacts.leads.push({
      id: 'lead_1',
      name: 'Anita Sen',
      phone: '9830011111',
      altPhone: null,
      assignedToId: SALES_A.id,
      customerId: null,
    });
    const access = new WhatsappAccess(repo, contacts);
    const handle = new HandleWhatsappWebhookUseCase(repo);
    const now = new Date('2026-10-26T12:00:00.000Z');
    const send = new SendWhatsappMessageUseCase(repo, access, messenger, () => true, () => now);

    await handle.execute({
      payload: makeInbound({
        id: 's2',
        phone: '+919830011111',
        text: 'Hello',
        timestamp: '2026-10-26T10:00:00.000Z',
      }),
    });
    const [conv] = repo.conversations.values();

    // Confirmed failure (uncertain: false)
    messenger.nextSend = async () => {
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Meta refused the message.',
        waCode: 'MESSAGE_SEND_FAILED',
        uncertain: false,
      });
    };
    const failed = await send.execute(SALES_A, {
      conversationId: conv!.id,
      text: 'Retryable reply',
      clientRequestId: 'req-fail-001',
    });
    expect(failed.outcome).toBe('failed');
    expect(failed.message.status).toBe('failed');
    expect(failed.errorCode).toBe('MESSAGE_SEND_FAILED');

    // Uncertain timeout (uncertain: true)
    messenger.nextSend = async () => {
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'Timeout',
        uncertain: true,
      });
    };
    const uncertain = await send.execute(SALES_A, {
      conversationId: conv!.id,
      text: 'Uncertain reply',
      clientRequestId: 'req-timeout-001',
    });
    expect(uncertain.outcome).toBe('uncertain');
    expect(uncertain.message.status).toBe('uncertain');

    // Re-calling with same request ID must NOT call provider again
    const callsBefore = messenger.calls.length;
    const replay = await send.execute(SALES_A, {
      conversationId: conv!.id,
      text: 'Uncertain reply',
      clientRequestId: 'req-timeout-001',
    });
    expect(replay.outcome).toBe('uncertain');
    expect(messenger.calls.length).toBe(callsBefore);
  });

  it('Step 4: enforces 24-hour reply window and outbound pause kill-switch', async () => {
    const repo = new FakeWhatsappRepository();
    const contacts = new FakeCrmContacts();
    const messenger = new FakeWhatsappMessenger();
    contacts.leads.push({
      id: 'lead_1',
      name: 'Anita Sen',
      phone: '9830011111',
      altPhone: null,
      assignedToId: SALES_A.id,
      customerId: null,
    });
    const access = new WhatsappAccess(repo, contacts);
    const handle = new HandleWhatsappWebhookUseCase(repo);

    await handle.execute({
      payload: makeInbound({
        id: 'old1',
        phone: '+919830011111',
        text: 'Yesterday',
        timestamp: '2026-10-25T08:00:00.000Z',
      }),
    });
    const [conv] = repo.conversations.values();

    const expiredNow = new Date('2026-10-26T09:00:00.000Z'); // 25h later
    const sendExpired = new SendWhatsappMessageUseCase(
      repo,
      access,
      messenger,
      () => true,
      () => expiredNow,
    );
    await expect(
      sendExpired.execute(SALES_A, {
        conversationId: conv!.id,
        text: 'Late reply',
        clientRequestId: 'req-expired-001',
      }),
    ).rejects.toMatchObject({ statusCode: 409, code: 'CONFLICT' });
    expect(messenger.calls).toHaveLength(0);

    // Outbound kill-switch pauses replies with 503
    const sendPaused = new SendWhatsappMessageUseCase(
      repo,
      access,
      messenger,
      () => false,
      () => new Date('2026-10-25T09:00:00.000Z'),
    );
    await expect(
      sendPaused.execute(SALES_A, {
        conversationId: conv!.id,
        text: 'Paused reply',
        clientRequestId: 'req-paused-001',
      }),
    ).rejects.toMatchObject({ statusCode: 503, code: 'SERVICE_UNAVAILABLE' });
  });

  it('Step 5: applies delivery receipts monotonically, handles out-of-order and early receipts', async () => {
    const repo = new FakeWhatsappRepository();
    const contacts = new FakeCrmContacts();
    const messenger = new FakeWhatsappMessenger();
    contacts.leads.push({
      id: 'lead_1',
      name: 'Anita Sen',
      phone: '9830011111',
      altPhone: null,
      assignedToId: SALES_A.id,
      customerId: null,
    });
    const access = new WhatsappAccess(repo, contacts);
    const handle = new HandleWhatsappWebhookUseCase(repo);
    const send = new SendWhatsappMessageUseCase(
      repo,
      access,
      messenger,
      () => true,
      () => new Date('2026-10-26T10:30:00.000Z'),
    );

    await handle.execute({
      payload: makeInbound({
        id: 'rcpt_in',
        phone: '+919830011111',
        text: 'Hi',
        timestamp: '2026-10-26T10:00:00.000Z',
      }),
    });
    const [conv] = repo.conversations.values();

    // Case 1: Normal send -> read -> late delivered (must NOT move read back to delivered!)
    const sent1 = await send.execute(SALES_A, {
      conversationId: conv!.id,
      text: 'Reply 1',
      clientRequestId: 'req-rcpt-1',
    });
    expect(sent1.message.status).toBe('sent');

    await handle.execute({
      payload: {
        id: 'evt_read_1',
        type: 'message.status',
        created_at: '2026-10-26T10:31:00.000Z',
        data: {
          message_id: sent1.message.providerMessageId!,
          wamid: sent1.message.wamid!,
          status: 'read',
          timestamp: '2026-10-26T10:31:00.000Z',
          recipient: { phone: '+919830011111', user_id: null },
          error: null,
        },
      },
    });
    expect(repo.messages.find((m) => m.id === sent1.message.id)!.status).toBe('read');

    // Out-of-order older `delivered` receipt must NOT downgrade `read`
    await handle.execute({
      payload: {
        id: 'evt_delivered_late_1',
        type: 'message.status',
        created_at: '2026-10-26T10:30:30.000Z',
        data: {
          message_id: sent1.message.providerMessageId!,
          wamid: sent1.message.wamid!,
          status: 'delivered',
          timestamp: '2026-10-26T10:30:30.000Z',
          recipient: { phone: '+919830011111', user_id: null },
          error: null,
        },
      },
    });
    expect(repo.messages.find((m) => m.id === sent1.message.id)!.status).toBe('read');

    // Case 2: Early receipt arrives BEFORE POST /messages HTTP response returns
    messenger.nextSend = async () => {
      await handle.execute({
        payload: {
          id: 'evt_early_delivered',
          type: 'message.status',
          created_at: '2026-10-26T10:32:00.000Z',
          data: {
            message_id: 'wa_early_99',
            wamid: 'wamid.early_99',
            status: 'delivered',
            timestamp: '2026-10-26T10:32:00.000Z',
            recipient: { phone: '+919830011111', user_id: null },
            error: null,
          },
        },
      });
      return { wamid: 'wamid.early_99', messageId: 'wa_early_99', deduplicated: false };
    };
    const sent2 = await send.execute(SALES_A, {
      conversationId: conv!.id,
      text: 'Reply 2 with early receipt',
      clientRequestId: 'req-rcpt-2',
    });
    expect(sent2.message.status).toBe('delivered');
  });

  it('Step 5: cursor pagination loads older messages without gaps or duplicates when new messages arrive', async () => {
    const repo = new FakeWhatsappRepository();
    const contacts = new FakeCrmContacts();
    const access = new WhatsappAccess(repo, contacts);
    const handle = new HandleWhatsappWebhookUseCase(repo);
    const listMsgs = new ListWhatsappMessagesUseCase(repo, access);

    for (let i = 1; i <= 5; i++) {
      await handle.execute({
        payload: makeInbound({
          id: `pg_${i}`,
          phone: '+919830011111',
          text: `Message ${i}`,
          timestamp: `2026-10-26T10:0${i}:00.000Z`,
        }),
      });
    }
    const [conv] = repo.conversations.values();

    // Load latest 2 (Message 4, Message 5)
    const latest = await listMsgs.execute(ADMIN, {
      conversationId: conv!.id,
      page: 1,
      pageSize: 2,
    });
    expect(latest.items.map((m) => m.text)).toEqual(['Message 4', 'Message 5']);

    // New message 6 arrives while user is reading
    await handle.execute({
      payload: makeInbound({
        id: 'pg_6',
        phone: '+919830011111',
        text: 'Message 6',
        timestamp: '2026-10-26T10:06:00.000Z',
      }),
    });

    // Cursor `before` Message 4 still returns strictly Message 2 & Message 3 (zero duplicates/gaps!)
    const older = await listMsgs.execute(ADMIN, {
      conversationId: conv!.id,
      page: 1,
      pageSize: 2,
      before: latest.items[0]!.id,
    });
    expect(older.items.map((m) => m.text)).toEqual(['Message 2', 'Message 3']);

    const oldest = await listMsgs.execute(ADMIN, {
      conversationId: conv!.id,
      page: 1,
      pageSize: 2,
      before: older.items[0]!.id,
    });
    expect(oldest.items.map((m) => m.text)).toEqual(['Message 1']);
  });
});
