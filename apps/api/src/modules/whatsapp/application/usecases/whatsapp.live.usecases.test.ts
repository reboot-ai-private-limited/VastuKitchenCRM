import { describe, expect, it } from 'vitest';
import { Readable } from 'node:stream';
import { WaAgentError, type WaAgentTemplate } from '@/shared/whatsapp/waAgentClient.js';
import { WhatsappAccess, type WhatsappActor } from '../services/whatsappAccess.js';
import { StreamTicketStore } from '../services/streamTickets.js';
import { WhatsappEventBus, type WhatsappStreamEvent } from '../services/whatsappEvents.js';
import {
  FakeCrmContacts,
  FakeWhatsappMessenger,
  FakeWhatsappRepository,
} from '../testing/fakes.js';
import { GetWhatsappMediaUseCase } from './whatsapp.media.usecase.js';
import {
  FindWhatsappConversationByPhoneUseCase,
  ResolveWhatsappConversationUseCase,
} from './whatsapp.ops.usecases.js';
import {
  ListWhatsappTemplatesUseCase,
  SendWhatsappTemplateUseCase,
  StartWhatsappConversationUseCase,
  renderTemplateText,
} from './whatsapp.templates.usecases.js';
import {
  HandleWhatsappWebhookUseCase,
  ListWhatsappConversationsUseCase,
  MarkWhatsappReadUseCase,
} from './whatsapp.usecases.js';

const BIZ = '1381511211718233';
const ADMIN: WhatsappActor = { id: 'admin_1', role: 'ADMIN' };
const SALES_A: WhatsappActor = { id: 'sales_a', role: 'SALES' };
const SALES_B: WhatsappActor = { id: 'sales_b', role: 'SALES' };

const GREETING: WaAgentTemplate = {
  id: 'tpl_greet',
  name: 'greeting',
  language: 'en',
  category: 'UTILITY',
  status: 'APPROVED',
  bodyText: 'Hi {{1}}, your order {{2}} has shipped.',
  headerText: null,
  footerText: null,
  buttons: [],
  variables: [
    { id: 'body.1', component: 'body', token: '1' },
    { id: 'body.2', component: 'body', token: '2' },
    { id: 'button.0.1', component: 'button', token: '1' },
  ],
  headerMedia: null,
};
const OTP: WaAgentTemplate = {
  ...GREETING,
  id: 'tpl_otp',
  name: 'login_code',
  category: 'AUTHENTICATION',
  variables: [{ id: 'code', component: 'body', token: 'code' }],
};
const INVOICE: WaAgentTemplate = {
  ...GREETING,
  id: 'tpl_invoice',
  name: 'invoice',
  variables: [],
  headerMedia: { format: 'DOCUMENT', hasStoredFile: false, hasPreview: false, sampleUrl: null },
};
const PENDING: WaAgentTemplate = { ...GREETING, id: 'tpl_pending', status: 'PENDING' };

function setup() {
  const repo = new FakeWhatsappRepository();
  const contacts = new FakeCrmContacts();
  contacts.leads.push({
    id: 'lead_a',
    name: 'Anita',
    phone: '9876543210',
    altPhone: null,
    assignedToId: SALES_A.id,
    customerId: null,
  });
  const messenger = new FakeWhatsappMessenger();
  messenger.templates = [GREETING, OTP, INVOICE, PENDING];
  const access = new WhatsappAccess(repo, contacts);
  const bus = new WhatsappEventBus();
  const events: WhatsappStreamEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const now = () => new Date('2026-10-26T10:30:00.000Z');
  const send = new SendWhatsappTemplateUseCase(repo, access, messenger, () => true, now, bus);
  const start = new StartWhatsappConversationUseCase(
    repo,
    access,
    messenger,
    BIZ,
    () => true,
    now,
    bus,
  );
  return { repo, contacts, messenger, access, bus, events, send, start };
}

const vars = { 'body.1': 'Anita', 'body.2': 'SR-1', 'button.0.1': 'Gonçalves/1' };

describe('templates', () => {
  it('lists only approved, non-authentication templates', async () => {
    const { messenger } = setup();
    const list = await new ListWhatsappTemplatesUseCase(messenger).execute();
    expect(list.map((t) => t.id).sort()).toEqual(['tpl_greet', 'tpl_invoice']);
  });

  it('renders the body for the chat bubble', () => {
    expect(renderTemplateText(GREETING, { 'body.1': 'Anita', 'body.2': 'SR-1' })).toBe(
      'Hi Anita, your order SR-1 has shipped.',
    );
  });

  it('without provider body text, the bubble text lists the filled values', () => {
    const noBody = { ...GREETING, bodyText: null };
    expect(renderTemplateText(noBody, { 'body.1': 'Anita', 'body.2': 'SR-1' })).toBe(
      'greeting: Anita · SR-1',
    );
    expect(renderTemplateText(noBody, {})).toBe('Template: greeting');
  });

  it('starts a conversation for an admin with any unknown number and stores a template message', async () => {
    const { start, messenger, repo, events } = setup();
    const out = await start.execute(ADMIN, {
      phone: '+14155550123',
      templateId: 'tpl_greet',
      variables: vars,
      clientRequestId: 'req-00000001',
    });
    expect(out.result.outcome).toBe('accepted');
    expect(out.conversation.conversation.customerAddress).toBe('+14155550123');
    expect(out.conversation.match.contactMatchStatus).toBe('UNMATCHED');
    expect(messenger.templateCalls).toHaveLength(1);
    expect(messenger.templateCalls[0]?.to).toBe('+14155550123');
    const msg = repo.messages[0];
    expect(msg?.type).toBe('template');
    expect(msg?.templateName).toBe('greeting');
    expect(msg?.text).toBe('Hi Anita, your order SR-1 has shipped.');
    expect(events.some((e) => e.type === 'message.created')).toBe(true);
  });

  it('normalises a local Indian number to +91', async () => {
    const { start, messenger } = setup();
    await start.execute(ADMIN, {
      phone: '98765 43210',
      templateId: 'tpl_greet',
      variables: vars,
      clientRequestId: 'req-00000002',
    });
    expect(messenger.templateCalls[0]?.to).toBe('+919876543210');
  });

  it('rejects a number that cannot be E.164', async () => {
    const { start } = setup();
    await expect(
      start.execute(ADMIN, {
        phone: '123',
        templateId: 'tpl_greet',
        variables: vars,
        clientRequestId: 'req-00000003',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('lets a salesperson start only with their own lead; unmatched numbers are 404', async () => {
    const { start } = setup();
    const ok = await start.execute(SALES_A, {
      phone: '9876543210',
      templateId: 'tpl_greet',
      variables: vars,
      clientRequestId: 'req-00000004',
    });
    expect(ok.conversation.match.leadId).toBe('lead_a');
    await expect(
      start.execute(SALES_B, {
        phone: '9876543210',
        templateId: 'tpl_greet',
        variables: vars,
        clientRequestId: 'req-00000005',
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      start.execute(SALES_A, {
        phone: '+14155550123',
        templateId: 'tpl_greet',
        variables: vars,
        clientRequestId: 'req-00000006',
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('percent-encodes button values but not body values', async () => {
    const { start, messenger } = setup();
    await start.execute(ADMIN, {
      phone: '+14155550123',
      templateId: 'tpl_greet',
      variables: vars,
      clientRequestId: 'req-00000007',
    });
    const sent = messenger.templateCalls[0]?.variables;
    expect(sent?.['button.0.1']).toBe('Gon%C3%A7alves%2F1');
    expect(sent?.['body.1']).toBe('Anita');
  });

  it('refuses authentication, pending and unknown templates', async () => {
    const { start } = setup();
    for (const id of ['tpl_otp', 'tpl_pending', 'nope']) {
      await expect(
        start.execute(ADMIN, {
          phone: '+14155550123',
          templateId: id,
          variables: vars,
          clientRequestId: `req-${id}-0001`,
        }),
      ).rejects.toMatchObject({ statusCode: 400 });
    }
  });

  it('refuses when a declared slot is blank', async () => {
    const { start, messenger } = setup();
    await expect(
      start.execute(ADMIN, {
        phone: '+14155550123',
        templateId: 'tpl_greet',
        variables: { ...vars, 'body.2': '  ' },
        clientRequestId: 'req-00000008',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    expect(messenger.templateCalls).toHaveLength(0);
  });

  it('needs a header link only for a media template without a stored file', async () => {
    const { start, messenger } = setup();
    await expect(
      start.execute(ADMIN, {
        phone: '+14155550123',
        templateId: 'tpl_invoice',
        variables: {},
        clientRequestId: 'req-00000009',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
    await start.execute(ADMIN, {
      phone: '+14155550123',
      templateId: 'tpl_invoice',
      variables: {},
      headerMediaLink: 'https://files.example.com/a.pdf',
      clientRequestId: 'req-00000010',
    });
    expect(messenger.templateCalls[0]?.headerMediaLink).toBe('https://files.example.com/a.pdf');
    // A link for a template with no media header is refused.
    await expect(
      start.execute(ADMIN, {
        phone: '+14155550123',
        templateId: 'tpl_greet',
        variables: vars,
        headerMediaLink: 'https://files.example.com/a.pdf',
        clientRequestId: 'req-00000011',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('double submit with the same request id sends once', async () => {
    const { start, messenger } = setup();
    const input = {
      phone: '+14155550123',
      templateId: 'tpl_greet',
      variables: vars,
      clientRequestId: 'req-00000012',
    };
    const a = await start.execute(ADMIN, input);
    const b = await start.execute(ADMIN, input);
    expect(messenger.templateCalls).toHaveLength(1);
    expect(a.result.message.id).toBe(b.result.message.id);
    expect(b.result.outcome).toBe('deduplicated');
  });

  it('records a confirmed provider refusal as failed (not on WhatsApp / quota) with its reason', async () => {
    const { start, messenger } = setup();
    messenger.nextTemplateSend = async () => {
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'This number is not on WhatsApp.',
        waCode: 'MESSAGE_SEND_FAILED',
        metaCode: 131026,
        uncertain: false,
      });
    };
    const out = await start.execute(ADMIN, {
      phone: '+14155550123',
      templateId: 'tpl_greet',
      variables: vars,
      clientRequestId: 'req-00000013',
    });
    expect(out.result.outcome).toBe('failed');
    expect(out.result.errorMessage).toBe('This number is not on WhatsApp.');
  });

  it('a timeout leaves the message uncertain and does not resend', async () => {
    const { start, messenger } = setup();
    messenger.nextTemplateSend = async () => {
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'down',
        uncertain: true,
      });
    };
    const input = {
      phone: '+14155550123',
      templateId: 'tpl_greet',
      variables: vars,
      clientRequestId: 'req-00000014',
    };
    const first = await start.execute(ADMIN, input);
    expect(first.result.outcome).toBe('uncertain');
    const second = await start.execute(ADMIN, input);
    expect(second.result.outcome).toBe('uncertain');
    expect(messenger.templateCalls).toHaveLength(1);
  });

  it('sends a template into an existing conversation even when the 24h window is closed', async () => {
    const { start, send, repo } = setup();
    const first = await start.execute(ADMIN, {
      phone: '+14155550123',
      templateId: 'tpl_greet',
      variables: vars,
      clientRequestId: 'req-00000015',
    });
    const convId = first.conversation.conversation.id;
    expect((await repo.findConversationById(convId))?.lastInboundAt).toBeNull();
    const again = await send.execute(ADMIN, {
      conversationId: convId,
      templateId: 'tpl_greet',
      variables: vars,
      clientRequestId: 'req-00000016',
    });
    expect(again.outcome).toBe('accepted');
  });

  it('honours the outbound pause switch', async () => {
    const { repo, access, messenger } = setup();
    const start = new StartWhatsappConversationUseCase(repo, access, messenger, BIZ, () => false);
    await expect(
      start.execute(ADMIN, {
        phone: '+14155550123',
        templateId: 'tpl_greet',
        variables: vars,
        clientRequestId: 'req-00000017',
      }),
    ).rejects.toMatchObject({ statusCode: 503 });
  });
});

function inbound(opts: { id: string; phone: string; type?: string; media?: boolean }) {
  return {
    id: `evt_${opts.id}`,
    type: 'message.received',
    created_at: '2026-10-26T10:00:00.000Z',
    data: {
      message: {
        id: `m_${opts.id}`,
        wamid: `wamid.${opts.id}`,
        type: opts.type ?? 'text',
        text: 'hello',
        timestamp: '2026-10-26T10:00:00.000Z',
        reply_to_wamid: null,
        location: null,
        contacts: null,
      },
      from: { phone: opts.phone, user_id: null, name: 'Anita' },
      to: { phone_number_id: BIZ },
      media: opts.media
        ? { id: `media_${opts.id}`, type: 'image', mime_type: 'image/jpeg', filename: null, url: 'https://api.waagent.in/v1/media/x' }
        : null,
    },
  };
}

describe('live events', () => {
  it('publishes once for a new inbound message and nothing for a duplicate delivery', async () => {
    const { repo, bus, events } = setup();
    const uc = new HandleWhatsappWebhookUseCase(repo, bus);
    const payload = inbound({ id: 'one', phone: '+919876543210' });
    await uc.execute({ payload, deliveryId: 'd1' });
    expect(events.map((e) => e.type)).toEqual(['message.created', 'conversation.updated']);
    await uc.execute({ payload, deliveryId: 'd1' });
    expect(events).toHaveLength(2);
  });

  it('publishes message.status when a receipt advances a stored message', async () => {
    const { repo, bus, events, start } = setup();
    const out = await start.execute(ADMIN, {
      phone: '+14155550123',
      templateId: 'tpl_greet',
      variables: vars,
      clientRequestId: 'req-00000020',
    });
    events.length = 0;
    const uc = new HandleWhatsappWebhookUseCase(repo, bus);
    await uc.execute({
      payload: {
        id: 'status_1',
        type: 'message.status',
        created_at: '2026-10-26T10:00:05.000Z',
        data: {
          message_id: out.result.message.providerMessageId,
          wamid: out.result.message.wamid,
          status: 'delivered',
          timestamp: '2026-10-26T10:00:05.000Z',
          recipient: { phone: '+14155550123', user_id: null },
          error: null,
        },
      },
      deliveryId: 'status_1',
    });
    expect(events.map((e) => e.type)).toContain('message.status');
  });

  it('marking read publishes read.updated for that user only', async () => {
    const { repo, access, bus, events } = setup();
    const uc = new HandleWhatsappWebhookUseCase(repo, bus);
    await uc.execute({ payload: inbound({ id: 'r1', phone: '+919876543210' }), deliveryId: 'r1' });
    events.length = 0;
    const conv = [...repo.conversations.values()][0];
    await new MarkWhatsappReadUseCase(repo, access, bus).execute(SALES_A, {
      conversationId: conv?.id ?? '',
    });
    expect(events).toEqual([
      { type: 'read.updated', conversationId: conv?.id, userId: SALES_A.id },
    ]);
  });

  it('a throwing subscriber never breaks publishing', () => {
    const bus = new WhatsappEventBus();
    let seen = 0;
    bus.subscribe(() => {
      throw new Error('boom');
    });
    bus.subscribe(() => {
      seen++;
    });
    expect(() => bus.publish({ type: 'conversation.updated', conversationId: 'c' })).not.toThrow();
    expect(seen).toBe(1);
  });

  it('unsubscribe removes the listener', () => {
    const bus = new WhatsappEventBus();
    const off = bus.subscribe(() => undefined);
    expect(bus.size).toBe(1);
    off();
    expect(bus.size).toBe(0);
  });
});

describe('stream tickets', () => {
  it('are single use', () => {
    const store = new StreamTicketStore();
    const t = store.issue(ADMIN);
    expect(store.redeem(t)).toEqual(ADMIN);
    expect(store.redeem(t)).toBeNull();
  });

  it('expire after 30 seconds', () => {
    let now = 1_000_000;
    const store = new StreamTicketStore(() => now);
    const t = store.issue(ADMIN);
    now += 31_000;
    expect(store.redeem(t)).toBeNull();
  });

  it('reject unknown tickets', () => {
    expect(new StreamTicketStore().redeem('nope')).toBeNull();
  });
});

describe('media', () => {
  async function withMedia() {
    const ctx = setup();
    const uc = new HandleWhatsappWebhookUseCase(ctx.repo, ctx.bus);
    await uc.execute({
      payload: inbound({ id: 'img', phone: '+919876543210', type: 'image', media: true }),
      deliveryId: 'img',
    });
    const message = ctx.repo.messages[0];
    return { ...ctx, messageId: message?.id ?? '' };
  }

  it('streams the file to an authorised staff member', async () => {
    const { repo, access, messenger, messageId } = await withMedia();
    messenger.nextMedia = async () => ({
      stream: Readable.from(['abc']),
      contentType: 'image/jpeg',
      contentLength: 3,
      filename: null,
    });
    const media = await new GetWhatsappMediaUseCase(repo, access, messenger).execute(SALES_A, {
      messageId,
    });
    expect(media.contentType).toBe('image/jpeg');
  });

  it('is 404 for a salesperson who does not own the lead, and for a text message', async () => {
    const { repo, access, messenger, messageId } = await withMedia();
    const uc = new GetWhatsappMediaUseCase(repo, access, messenger);
    await expect(uc.execute(SALES_B, { messageId })).rejects.toMatchObject({ statusCode: 404 });
    await expect(uc.execute(ADMIN, { messageId: 'missing' })).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('passes through the provider gone / too large errors', async () => {
    const { repo, access, messenger, messageId } = await withMedia();
    messenger.nextMedia = async () => {
      throw new WaAgentError({
        statusCode: 410,
        code: 'NOT_FOUND',
        message: 'gone',
        waCode: 'MEDIA_GONE',
        uncertain: false,
      });
    };
    await expect(
      new GetWhatsappMediaUseCase(repo, access, messenger).execute(ADMIN, { messageId }),
    ).rejects.toMatchObject({ statusCode: 410 });
  });
});

describe('conversation status and lookup', () => {
  it('resolve hides from the open list and an inbound message reopens it', async () => {
    const { repo, access, bus } = setup();
    const hook = new HandleWhatsappWebhookUseCase(repo, bus);
    await hook.execute({ payload: inbound({ id: 's1', phone: '+919876543210' }), deliveryId: 's1' });
    const conv = [...repo.conversations.values()][0];
    const list = new ListWhatsappConversationsUseCase(repo, access);
    const resolve = new ResolveWhatsappConversationUseCase(repo, access, bus);

    await resolve.execute(SALES_A, { conversationId: conv?.id ?? '', resolved: true });
    expect((await list.execute(SALES_A, { page: 1, pageSize: 20, status: 'OPEN' })).items).toHaveLength(0);
    expect(
      (await list.execute(SALES_A, { page: 1, pageSize: 20, status: 'RESOLVED' })).items,
    ).toHaveLength(1);

    await hook.execute({ payload: inbound({ id: 's2', phone: '+919876543210' }), deliveryId: 's2' });
    expect((await list.execute(SALES_A, { page: 1, pageSize: 20, status: 'OPEN' })).items).toHaveLength(1);
  });

  it('a salesperson cannot resolve a thread they cannot see', async () => {
    const { repo, access, bus } = setup();
    await new HandleWhatsappWebhookUseCase(repo, bus).execute({
      payload: inbound({ id: 's3', phone: '+919876543210' }),
      deliveryId: 's3',
    });
    const conv = [...repo.conversations.values()][0];
    await expect(
      new ResolveWhatsappConversationUseCase(repo, access, bus).execute(SALES_B, {
        conversationId: conv?.id ?? '',
        resolved: true,
      }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('by-phone returns null (not an error) when the actor may not see the thread', async () => {
    const { repo, access, bus } = setup();
    await new HandleWhatsappWebhookUseCase(repo, bus).execute({
      payload: inbound({ id: 's4', phone: '+919876543210' }),
      deliveryId: 's4',
    });
    const find = new FindWhatsappConversationByPhoneUseCase(repo, access, BIZ);
    expect((await find.execute(SALES_A, { phone: '9876543210' }))?.match.leadId).toBe('lead_a');
    expect(await find.execute(SALES_B, { phone: '9876543210' })).toBeNull();
    expect(await find.execute(ADMIN, { phone: '9000000000' })).toBeNull();
    expect(await find.execute(ADMIN, { phone: '' })).toBeNull();
  });
});
