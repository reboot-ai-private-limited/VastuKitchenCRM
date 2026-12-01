import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorHandler } from '@/shared/http/error-handler.js';
import { signAccessToken } from '@/shared/http/jwt.util.js';
import { signWaAgentWebhook } from '@/shared/whatsapp/waAgentWebhook.js';
import { WhatsappAccess } from '../application/services/whatsappAccess.js';
import {
  FakeCrmContacts,
  FakeWhatsappMessenger,
  FakeWhatsappRepository,
} from '../application/testing/fakes.js';
import {
  HandleWhatsappWebhookUseCase,
  ListWhatsappConversationsUseCase,
  ListWhatsappMessagesUseCase,
  MarkWhatsappReadUseCase,
  SendWhatsappMessageUseCase,
} from '../application/usecases/whatsapp.usecases.js';
import {
  makeListConversationsController,
  makeListMessagesController,
  makeMarkReadController,
  makeSendMessageController,
  makeWebhookController,
} from './whatsapp.controller.js';
import { buildWhatsappRouter } from './whatsapp.route.js';

const WEBHOOK_SECRET = 'whsec_route_test_secret_999';
const ADMIN_ID = '507f1f77bcf86cd799439011';
const SALES_A_ID = '507f1f77bcf86cd799439012';
const SALES_B_ID = '507f1f77bcf86cd799439013';
const HR_ID = '507f1f77bcf86cd799439014';

function loadFixtureRaw(name: string): string {
  return readFileSync(
    new URL(`../../../shared/whatsapp/fixtures/${name}`, import.meta.url),
    'utf8',
  );
}

let base = '';
let server: ReturnType<ReturnType<typeof express>['listen']>;
let repo: FakeWhatsappRepository;
let contacts: FakeCrmContacts;
let messenger: FakeWhatsappMessenger;
let pilotAdminOnly = false;
let outboundEnabled = true;

beforeAll(async () => {
  repo = new FakeWhatsappRepository();
  contacts = new FakeCrmContacts();
  messenger = new FakeWhatsappMessenger();
  contacts.leads.push({
    id: 'lead_anita',
    name: 'Test Customer',
    phone: '9876543210',
    altPhone: null,
    assignedToId: SALES_A_ID,
    customerId: null,
  });

  const access = new WhatsappAccess(repo, contacts);
  const handleWebhook = new HandleWhatsappWebhookUseCase(repo);
  const listConversations = new ListWhatsappConversationsUseCase(repo, access);
  const listMessages = new ListWhatsappMessagesUseCase(repo, access);
  const markRead = new MarkWhatsappReadUseCase(repo, access);
  const sendMessage = new SendWhatsappMessageUseCase(
    repo,
    access,
    messenger,
    () => outboundEnabled,
    () => new Date('2026-10-26T10:30:00.000Z'),
  );

  const app = express();
  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as express.Request & { rawBody?: Buffer }).rawBody = buf;
      },
    }),
  );
  app.use(
    '/api/whatsapp',
    buildWhatsappRouter({
      webhook: makeWebhookController(handleWebhook, () => WEBHOOK_SECRET),
      listConversations: makeListConversationsController(listConversations),
      listMessages: makeListMessagesController(listMessages),
      markRead: makeMarkReadController(markRead),
      sendMessage: makeSendMessageController(sendMessage),
      isPilotAdminOnly: () => pilotAdminOnly,
    }),
  );
  app.use(errorHandler);

  await new Promise<void>((resolve) => {
    server = app.listen(0, resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/whatsapp`;
});

afterAll(() => {
  server.close();
});

describe('WhatsApp inbox routes (Steps 2 & 3)', () => {
  it('rejects unsigned or tampered webhook callbacks with 401 and persists nothing', async () => {
    const rawBody = loadFixtureRaw('message-received-text.json');
    const res = await fetch(`${base}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-waagent-event': 'message.received',
        'x-waagent-delivery': 'deliv_bad_1',
        'x-waagent-timestamp': String(Math.floor(Date.now() / 1000)),
        'x-waagent-signature': 'v1=deadbeef',
      },
      body: rawBody,
    });
    expect(res.status).toBe(401);
    expect(repo.messages.length).toBe(0);
  });

  it('echoes challenge on signed webhook.test', async () => {
    const rawBody = loadFixtureRaw('webhook-test.json');
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signWaAgentWebhook({ secret: WEBHOOK_SECRET, rawBody, timestamp: ts });

    const res = await fetch(`${base}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-waagent-event': 'webhook.test',
        'x-waagent-delivery': 'evt_test_0b7f2c1e-5a1d-4c88-9a43-2f4d8e6b7a10',
        'x-waagent-timestamp': ts,
        'x-waagent-signature': sig,
      },
      body: rawBody,
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ challenge: '9f2c6a41d3b84e07a5c1e2f3b4d5a697' });
  });

  it('enforces WhatsApp permission, CRM ownership, direct-ID isolation, per-user unread, and pilot gate', async () => {
    const rawBody = loadFixtureRaw('message-received-text.json');
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = signWaAgentWebhook({ secret: WEBHOOK_SECRET, rawBody, timestamp: ts });

    const headers = {
      'content-type': 'application/json',
      'x-waagent-event': 'message.received',
      'x-waagent-delivery': 'msg_in_65f1c0a2b7d4e83a9c1f0b11',
      'x-waagent-timestamp': ts,
      'x-waagent-signature': sig,
    };

    expect((await fetch(`${base}/webhook`, { method: 'POST', headers, body: rawBody })).status).toBe(
      200,
    );
    // Duplicate retry produces no second message
    expect(
      await (await fetch(`${base}/webhook`, { method: 'POST', headers, body: rawBody })).json(),
    ).toEqual({ ok: true, duplicate: true });

    // Unauthenticated -> 401
    expect((await fetch(`${base}/conversations`)).status).toBe(401);

    // Role without whatsapp permission (HR) -> 403
    const hrToken = signAccessToken(HR_ID, 'HR');
    expect(
      (await fetch(`${base}/conversations`, { headers: { Authorization: `Bearer ${hrToken}` } }))
        .status,
    ).toBe(403);

    // Assigned salesperson (SALES A) sees the conversation with unreadCount = 1 and can open it
    const salesAToken = signAccessToken(SALES_A_ID, 'SALES');
    const convResA = await fetch(`${base}/conversations`, {
      headers: { Authorization: `Bearer ${salesAToken}` },
    });
    expect(convResA.status).toBe(200);
    const convBodyA = (await convResA.json()) as {
      data: { items: Array<{ id: string; unreadCount: number }>; total: number };
    };
    expect(convBodyA.data.total).toBe(1);
    expect(convBodyA.data.items[0]!.unreadCount).toBe(1);
    const convId = convBodyA.data.items[0]!.id;

    expect(
      (
        await fetch(`${base}/conversations/${convId}/messages`, {
          headers: { Authorization: `Bearer ${salesAToken}` },
        })
      ).status,
    ).toBe(200);

    // Unassigned salesperson (SALES B) cannot find it in search or fetch directly by ID
    const salesBToken = signAccessToken(SALES_B_ID, 'SALES');
    const searchB = (await (
      await fetch(`${base}/conversations?search=9876543210`, {
        headers: { Authorization: `Bearer ${salesBToken}` },
      })
    ).json()) as { data: { total: number } };
    expect(searchB.data.total).toBe(0);

    expect(
      (
        await fetch(`${base}/conversations/${convId}/messages`, {
          headers: { Authorization: `Bearer ${salesBToken}` },
        })
      ).status,
    ).toBe(404);

    // Salesperson A marks read -> A's unread drops to 0, Admin's unread stays 1
    expect(
      (
        await fetch(`${base}/conversations/${convId}/read`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${salesAToken}`,
            'content-type': 'application/json',
          },
          body: JSON.stringify({}),
        })
      ).status,
    ).toBe(200);

    const adminToken = signAccessToken(ADMIN_ID, 'ADMIN');
    const afterA = (await (
      await fetch(`${base}/conversations`, {
        headers: { Authorization: `Bearer ${salesAToken}` },
      })
    ).json()) as { data: { items: Array<{ unreadCount: number }> } };
    const afterAdmin = (await (
      await fetch(`${base}/conversations`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      })
    ).json()) as { data: { items: Array<{ unreadCount: number }> } };
    expect(afterA.data.items[0]!.unreadCount).toBe(0);
    expect(afterAdmin.data.items[0]!.unreadCount).toBe(1);

    // Pilot admin gate blocks non-admin when enabled
    pilotAdminOnly = true;
    expect(
      (
        await fetch(`${base}/conversations`, {
          headers: { Authorization: `Bearer ${salesAToken}` },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await fetch(`${base}/conversations`, {
          headers: { Authorization: `Bearer ${adminToken}` },
        })
      ).status,
    ).toBe(200);
    pilotAdminOnly = false;

    // Step 4: Assigned salesperson sends reply with idempotency; unassigned salesperson gets 404
    const sendUnassigned = await fetch(`${base}/conversations/${convId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${salesBToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: 'Unauthorized reply', clientRequestId: 'req-unauth-01' }),
    });
    expect(sendUnassigned.status).toBe(404);

    const send1 = await fetch(`${base}/conversations/${convId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${salesAToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: 'Sure, sending the quote!', clientRequestId: 'req-route-01' }),
    });
    expect(send1.status).toBe(200);
    const send1Body = (await send1.json()) as {
      data: { outcome: string; message: { senderUserId: string; status: string } };
    };
    expect(send1Body.data.outcome).toBe('accepted');
    expect(send1Body.data.message.senderUserId).toBe(SALES_A_ID);
    expect(send1Body.data.message.status).toBe('sent');

    // Double-click with same clientRequestId -> deduplicated, still 1 provider call
    const send2 = await fetch(`${base}/conversations/${convId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${salesAToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: 'Sure, sending the quote!', clientRequestId: 'req-route-01' }),
    });
    expect(send2.status).toBe(200);
    expect(((await send2.json()) as { data: { outcome: string } }).data.outcome).toBe(
      'deduplicated',
    );
    expect(messenger.calls).toHaveLength(1);

    // Step 6: OTP / proposal status webhooks never create inbox conversations or messages
    const convCountBefore = repo.conversations.size;
    const msgCountBefore = repo.messages.length;
    const otpStatusBody = JSON.stringify({
      id: 'status_otp_wamid_1_delivered',
      type: 'message.status',
      created_at: '2026-10-26T10:35:00.000Z',
      data: {
        message_id: 'wa_otp_msg_1',
        wamid: 'wamid.OTP_NEVER_IN_INBOX',
        status: 'delivered',
        timestamp: '2026-10-26T10:35:00.000Z',
        recipient: { phone: '+919999000011', user_id: null },
        error: null,
      },
    });
    const otpTs = String(Math.floor(Date.now() / 1000));
    const otpSig = signWaAgentWebhook({
      secret: WEBHOOK_SECRET,
      rawBody: otpStatusBody,
      timestamp: otpTs,
    });
    expect(
      (
        await fetch(`${base}/webhook`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-waagent-event': 'message.status',
            'x-waagent-delivery': 'status_otp_wamid_1_delivered',
            'x-waagent-timestamp': otpTs,
            'x-waagent-signature': otpSig,
          },
          body: otpStatusBody,
        })
      ).status,
    ).toBe(200);
    expect(repo.conversations.size).toBe(convCountBefore);
    expect(repo.messages.length).toBe(msgCountBefore);

    // Step 6: Outbound pause switch blocks replies (503) while inbound webhook capture continues (200)
    outboundEnabled = false;
    const pausedSend = await fetch(`${base}/conversations/${convId}/messages`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${salesAToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ text: 'Should be paused', clientRequestId: 'req-paused-route' }),
    });
    expect(pausedSend.status).toBe(503);

    const inboundWhilePaused = loadFixtureRaw('message-received-image.json');
    const inTs = String(Math.floor(Date.now() / 1000));
    const inSig = signWaAgentWebhook({
      secret: WEBHOOK_SECRET,
      rawBody: inboundWhilePaused,
      timestamp: inTs,
    });
    expect(
      (
        await fetch(`${base}/webhook`, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-waagent-event': 'message.received',
            'x-waagent-delivery': 'msg_in_65f1c0a2b7d4e83a9c1f0b22',
            'x-waagent-timestamp': inTs,
            'x-waagent-signature': inSig,
          },
          body: inboundWhilePaused,
        })
      ).status,
    ).toBe(200);
    expect(repo.messages.length).toBe(msgCountBefore + 1);
    outboundEnabled = true;
  });
});
