import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { errorHandler } from '@/shared/http/error-handler.js';
import { signAccessToken } from '@/shared/http/jwt.util.js';
import { WaAgentError } from '@/shared/whatsapp/waAgentClient.js';
import { signWaAgentWebhook } from '@/shared/whatsapp/waAgentWebhook.js';
import { WhatsappAccess } from '../application/services/whatsappAccess.js';
import {
  FakeCrmContacts,
  FakeWhatsappMessenger,
  FakeWhatsappRepository,
} from '../application/testing/fakes.js';
import { StreamTicketStore } from '../application/services/streamTickets.js';
import { WhatsappEventBus } from '../application/services/whatsappEvents.js';
import { GetWhatsappMediaUseCase } from '../application/usecases/whatsapp.media.usecase.js';
import {
  FindWhatsappConversationByPhoneUseCase,
  GetWhatsappConversationUseCase,
  OpenWhatsappConversationUseCase,
  ResolveWhatsappConversationUseCase,
} from '../application/usecases/whatsapp.ops.usecases.js';
import {
  ListWhatsappTemplatesUseCase,
  SendWhatsappTemplateUseCase,
  StartWhatsappConversationUseCase,
} from '../application/usecases/whatsapp.templates.usecases.js';
import {
  HandleWhatsappWebhookUseCase,
  ListWhatsappConversationsUseCase,
  ListWhatsappMessagesUseCase,
  MarkWhatsappReadUseCase,
  SendWhatsappMessageUseCase,
} from '../application/usecases/whatsapp.usecases.js';
import {
  makeFindByPhoneController,
  makeGetConversationController,
  makeOpenConversationController,
  makeListTemplatesController,
  makeMediaController,
  makeResolveController,
  makeSendTemplateController,
  makeStartConversationController,
  makeListConversationsController,
  makeListMessagesController,
  makeMarkReadController,
  makeSendMessageController,
  makeWebhookController,
} from './whatsapp.controller.js';
import { makeStreamController, makeStreamTicketController } from './whatsapp.stream.controller.js';
import { buildWhatsappRouter } from './whatsapp.route.js';

const WEBHOOK_SECRET = 'whsec_route_test_secret_999';
let webhookSecret: string | undefined = WEBHOOK_SECRET;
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
let streamEnabled = true;
const bus = new WhatsappEventBus();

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
  const tickets = new StreamTicketStore();
  const nowFn = () => new Date('2026-10-26T10:30:00.000Z');
  messenger.templates = [
    {
      id: 'tpl_greet',
      name: 'greeting',
      language: 'en',
      category: 'UTILITY',
      status: 'APPROVED',
      bodyText: 'Hi {{1}}',
      headerText: null,
      footerText: null,
      buttons: [],
      variables: [{ id: 'body.1', component: 'body', token: '1' }],
      headerMedia: null,
    },
  ];
  const handleWebhook = new HandleWhatsappWebhookUseCase(repo, bus);
  const listConversations = new ListWhatsappConversationsUseCase(repo, access);
  const listMessages = new ListWhatsappMessagesUseCase(repo, access);
  const markRead = new MarkWhatsappReadUseCase(repo, access, bus);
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
      webhook: makeWebhookController(handleWebhook, () => webhookSecret),
      listConversations: makeListConversationsController(listConversations),
      templateHeader: ((_req, res) => void res.sendStatus(404)) as express.RequestHandler,
      listMessages: makeListMessagesController(listMessages),
      markRead: makeMarkReadController(markRead),
      sendMessage: makeSendMessageController(sendMessage),
      listTemplates: makeListTemplatesController(new ListWhatsappTemplatesUseCase(messenger)),
      sendTemplate: makeSendTemplateController(
        new SendWhatsappTemplateUseCase(repo, access, messenger, () => outboundEnabled, nowFn, bus),
      ),
      startConversation: makeStartConversationController(
        new StartWhatsappConversationUseCase(
          repo,
          access,
          messenger,
          '1381511211718233',
          () => outboundEnabled,
          nowFn,
          bus,
        ),
      ),
      resolve: makeResolveController(new ResolveWhatsappConversationUseCase(repo, access, bus)),
      openConversation: makeOpenConversationController(
        new OpenWhatsappConversationUseCase(repo, access, '1381511211718233'),
      ),
      getConversation: makeGetConversationController(new GetWhatsappConversationUseCase(repo, access)),
      findByPhone: makeFindByPhoneController(
        new FindWhatsappConversationByPhoneUseCase(repo, access, '1381511211718233'),
      ),
      media: makeMediaController(new GetWhatsappMediaUseCase(repo, access, messenger)),
      streamTicket: makeStreamTicketController(tickets, () => streamEnabled),
      stream: makeStreamController({
        tickets,
        bus,
        access,
        isEnabled: () => streamEnabled,
        isPilotAdminOnly: () => pilotAdminOnly,
      }),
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

  it('before a secret exists, answers only the unsigned challenge and 503s real events', async () => {
    webhookSecret = undefined;
    try {
      const testBody = loadFixtureRaw('webhook-test.json');
      const ok = await fetch(`${base}/webhook`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: testBody,
      });
      expect(ok.status).toBe(200);
      expect(await ok.json()).toEqual({ challenge: '9f2c6a41d3b84e07a5c1e2f3b4d5a697' });

      const before = repo.messages.length;
      const real = await fetch(`${base}/webhook`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: loadFixtureRaw('message-received-text.json'),
      });
      expect(real.status).toBe(503);
      expect(repo.messages.length).toBe(before);
    } finally {
      webhookSecret = WEBHOOK_SECRET;
    }
  });

  it('once a secret is set, an unsigned challenge is rejected with 401', async () => {
    const res = await fetch(`${base}/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: loadFixtureRaw('webhook-test.json'),
    });
    expect(res.status).toBe(401);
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

describe('WhatsApp templates, media and live stream routes', () => {
  const admin = () => ({
    Authorization: `Bearer ${signAccessToken(ADMIN_ID, 'ADMIN')}`,
    'content-type': 'application/json',
  });
  const salesA = () => ({
    Authorization: `Bearer ${signAccessToken(SALES_A_ID, 'SALES')}`,
    'content-type': 'application/json',
  });
  const salesB = () => ({
    Authorization: `Bearer ${signAccessToken(SALES_B_ID, 'SALES')}`,
    'content-type': 'application/json',
  });
  const hr = () => ({ Authorization: `Bearer ${signAccessToken(HR_ID, 'HR')}` });

  it('lists approved templates for staff, 401 anonymous, 403 for a role without WhatsApp', async () => {
    expect((await fetch(`${base}/templates`)).status).toBe(401);
    expect((await fetch(`${base}/templates`, { headers: hr() })).status).toBe(403);
    const res = await fetch(`${base}/templates`, { headers: salesA() });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: Array<{ id: string }> };
    expect(body.data.map((t) => t.id)).toEqual(['tpl_greet']);
  });

  it('admin starts a chat with any number; the template shows in the thread', async () => {
    const res = await fetch(`${base}/conversations`, {
      method: 'POST',
      headers: admin(),
      body: JSON.stringify({
        phone: '+14155550199',
        templateId: 'tpl_greet',
        variables: { 'body.1': 'Sam' },
        clientRequestId: 'route-start-0001',
      }),
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { outcome: string; conversation: { id: string; customerPhone: string } };
    };
    expect(body.data.outcome).toBe('accepted');
    expect(body.data.conversation.customerPhone).toBe('+14155550199');

    const msgs = (await (
      await fetch(`${base}/conversations/${body.data.conversation.id}/messages`, {
        headers: admin(),
      })
    ).json()) as { data: { items: Array<{ type: string; text: string; templateName: string }> } };
    expect(msgs.data.items[0]).toMatchObject({
      type: 'template',
      text: 'Hi Sam',
      templateName: 'greeting',
    });
  });

  it('validates the body and refuses a salesperson who does not own the lead', async () => {
    const bad = await fetch(`${base}/conversations`, {
      method: 'POST',
      headers: admin(),
      body: JSON.stringify({ phone: '+14155550199' }),
    });
    expect(bad.status).toBe(400);

    const forbidden = await fetch(`${base}/conversations`, {
      method: 'POST',
      headers: salesB(),
      body: JSON.stringify({
        phone: '9876543210',
        templateId: 'tpl_greet',
        variables: { 'body.1': 'Sam' },
        clientRequestId: 'route-start-0002',
      }),
    });
    expect(forbidden.status).toBe(404);
  });

  it('serves media only to authorised staff and maps a gone file to 410', async () => {
    const msg = repo.messages.find((m) => m.mediaMeta);
    expect(msg).toBeTruthy();
    const id = msg?.id ?? '';
    messenger.nextMedia = async () => ({
      stream: Readable.from([Buffer.from('PNGDATA')]),
      contentType: 'image/png',
      contentLength: 7,
      filename: null,
    });
    const ok = await fetch(`${base}/messages/${id}/media`, { headers: salesA() });
    expect(ok.status).toBe(200);
    expect(ok.headers.get('content-type')).toBe('image/png');
    expect(ok.headers.get('content-disposition')).toBe('inline');
    expect(ok.headers.get('x-content-type-options')).toBe('nosniff');
    expect(await ok.text()).toBe('PNGDATA');

    expect((await fetch(`${base}/messages/${id}/media`, { headers: salesB() })).status).toBe(404);
    expect((await fetch(`${base}/messages/${id}/media`)).status).toBe(401);

    messenger.nextMedia = async () => {
      throw new WaAgentError({
        statusCode: 410,
        code: 'NOT_FOUND',
        message: 'gone',
        waCode: 'MEDIA_GONE',
        uncertain: false,
      });
    };
    expect((await fetch(`${base}/messages/${id}/media`, { headers: salesA() })).status).toBe(410);
  });

  it('never serves customer-controlled SVG/HTML as itself (stored-XSS guard)', async () => {
    const id = repo.messages.find((m) => m.mediaMeta)?.id ?? '';
    for (const type of ['image/svg+xml', 'text/html', 'application/xhtml+xml', 'text/xml']) {
      messenger.nextMedia = async () => ({
        stream: Readable.from([Buffer.from('<script>alert(1)</script>')]),
        contentType: type,
        contentLength: null,
        filename: 'evil.svg',
      });
      const res = await fetch(`${base}/messages/${id}/media`, { headers: salesA() });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-type')).toBe('application/octet-stream');
      expect(res.headers.get('content-disposition')).toMatch(/^attachment/);
      expect(res.headers.get('content-security-policy')).toContain('sandbox');
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
      await res.text();
    }
    // An allowlisted type is still shown inline.
    messenger.nextMedia = async () => ({
      stream: Readable.from([Buffer.from('x')]),
      contentType: 'image/jpeg; charset=binary',
      contentLength: 1,
      filename: null,
    });
    const ok = await fetch(`${base}/messages/${id}/media`, { headers: salesA() });
    expect(ok.headers.get('content-type')).toBe('image/jpeg');
    expect(ok.headers.get('content-disposition')).toBe('inline');
    await ok.text();
  });

  it('resolves a conversation, filters by status, and looks one up by phone', async () => {
    const list = (await (
      await fetch(`${base}/conversations?status=OPEN`, { headers: salesA() })
    ).json()) as { data: { items: Array<{ id: string }> } };
    const convId = list.data.items[0]?.id ?? '';

    const resolved = await fetch(`${base}/conversations/${convId}/resolve`, {
      method: 'POST',
      headers: salesA(),
      body: JSON.stringify({ resolved: true }),
    });
    expect(resolved.status).toBe(200);
    const open = (await (
      await fetch(`${base}/conversations?status=OPEN`, { headers: salesA() })
    ).json()) as { data: { total: number } };
    expect(open.data.total).toBe(0);
    const done = (await (
      await fetch(`${base}/conversations?status=RESOLVED`, { headers: salesA() })
    ).json()) as { data: { items: Array<{ id: string; status: string }> } };
    expect(done.data.items[0]).toMatchObject({ id: convId, status: 'RESOLVED' });

    const found = (await (
      await fetch(`${base}/conversations/by-phone?phone=9876543210`, { headers: salesA() })
    ).json()) as { data: { id: string } | null };
    expect(found.data?.id).toBe(convId);
    const hidden = (await (
      await fetch(`${base}/conversations/by-phone?phone=9876543210`, { headers: salesB() })
    ).json()) as { data: unknown };
    expect(hidden.data).toBeNull();

    expect(
      (
        await fetch(`${base}/conversations/${convId}/resolve`, {
          method: 'POST',
          headers: salesB(),
          body: JSON.stringify({ resolved: false }),
        })
      ).status,
    ).toBe(404);
  });

  it('streams live events to the right user only, using a single-use ticket', async () => {
    const getTicket = async (headers: Record<string, string>) =>
      ((await (await fetch(`${base}/stream-ticket`, { method: 'POST', headers })).json()) as {
        data: { ticket: string };
      }).data.ticket;

    expect((await fetch(`${base}/stream`)).status).toBe(401);
    expect((await fetch(`${base}/stream?ticket=bogus`)).status).toBe(401);

    const ticketA = await getTicket(salesA());
    const ctrl = new AbortController();
    const res = await fetch(`${base}/stream?ticket=${ticketA}`, { signal: ctrl.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    // The ticket is spent.
    expect((await fetch(`${base}/stream?ticket=${ticketA}`)).status).toBe(401);

    const convA = [...repo.conversations.values()].find((c) => c.customerAddress === '+919876543210');
    const convOther = [...repo.conversations.values()].find((c) => c.customerAddress === '+14155550199');
    bus.publish({ type: 'conversation.updated', conversationId: convOther?.id ?? 'x' });
    bus.publish({ type: 'message.created', conversationId: convA?.id ?? 'x', messageId: 'm1' });

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline && !text.includes('message.created')) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value);
    }
    ctrl.abort();
    expect(text).toContain('event: message.created');
    expect(text).toContain(convA?.id ?? 'missing');
    // The unrelated admin-only conversation was never forwarded to the salesperson.
    expect(text).not.toContain(convOther?.id ?? 'missing');
  });

  it('turns the stream off with the kill switch', async () => {
    streamEnabled = false;
    const t = await fetch(`${base}/stream-ticket`, { method: 'POST', headers: salesA() });
    expect(t.status).toBe(503);
    expect((await fetch(`${base}/stream?ticket=x`)).status).toBe(503);
    streamEnabled = true;
  });
});
