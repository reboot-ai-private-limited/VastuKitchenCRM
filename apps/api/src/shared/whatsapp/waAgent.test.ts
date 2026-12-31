import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { logger } from '@/shared/logging/logger.js';
import { WaAgentClient, WaAgentError } from './waAgentClient.js';
import {
  redactWaAgentPayload,
  signWaAgentWebhook,
  verifyWaAgentWebhook,
  waAgentWebhookEventSchema,
} from './waAgentWebhook.js';

function loadFixture<T = unknown>(name: string): T {
  const raw = readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
  return JSON.parse(raw) as T;
}

function mockJsonResponse(status: number, body: unknown, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      ...headers,
    },
  });
}

describe('verifyWaAgentWebhook', () => {
  const secret = 'whsec_test_secret_key_12345';
  const nowSec = 1_760_000_000;

  it('accepts a valid single signature within the clock window', () => {
    const rawBody = Buffer.from(JSON.stringify(loadFixture('message-received-text.json')), 'utf8');
    const timestamp = String(nowSec - 120);
    const sig = signWaAgentWebhook({ secret, rawBody, timestamp });

    const res = verifyWaAgentWebhook({
      secret,
      rawBody,
      timestamp,
      signatureHeader: sig,
      nowSec,
    });
    expect(res).toEqual({ ok: true });
  });

  it('accepts dual-signature rotation when the second v1 signature matches', () => {
    const rawBody = JSON.stringify(loadFixture('webhook-test.json'));
    const timestamp = String(nowSec);
    const oldSig = signWaAgentWebhook({ secret: 'old-rotated-secret', rawBody, timestamp });
    const newSig = signWaAgentWebhook({ secret, rawBody, timestamp });

    const res = verifyWaAgentWebhook({
      secret,
      rawBody,
      timestamp,
      signatureHeader: `${oldSig}, ${newSig}`,
      nowSec,
    });
    expect(res).toEqual({ ok: true });
  });

  it('verifies exact multi-byte UTF-8 raw Buffer bytes', () => {
    const rawBody = Buffer.from('{"text":"नमस्ते 👋 kitchen"}', 'utf8');
    const timestamp = String(nowSec);
    const sig = signWaAgentWebhook({ secret, rawBody, timestamp });

    expect(
      verifyWaAgentWebhook({
        secret,
        rawBody,
        timestamp,
        signatureHeader: sig,
        nowSec,
      }),
    ).toEqual({ ok: true });
  });

  it('rejects a tampered body', () => {
    const rawBody = '{"id":"evt_1","type":"webhook.test"}';
    const timestamp = String(nowSec);
    const sig = signWaAgentWebhook({ secret, rawBody, timestamp });

    expect(
      verifyWaAgentWebhook({
        secret,
        rawBody: '{"id":"evt_2","type":"webhook.test"}',
        timestamp,
        signatureHeader: sig,
        nowSec,
      }),
    ).toEqual({ ok: false, reason: 'signature_mismatch' });
  });

  it('rejects wrong secret, missing secret, stale/future timestamp, and bad headers', () => {
    const rawBody = '{"ok":true}';
    const timestamp = String(nowSec);
    const sig = signWaAgentWebhook({ secret, rawBody, timestamp });

    expect(
      verifyWaAgentWebhook({
        secret: 'wrong-secret',
        rawBody,
        timestamp,
        signatureHeader: sig,
        nowSec,
      }),
    ).toEqual({ ok: false, reason: 'signature_mismatch' });

    expect(
      verifyWaAgentWebhook({
        secret: '',
        rawBody,
        timestamp,
        signatureHeader: sig,
        nowSec,
      }),
    ).toEqual({ ok: false, reason: 'missing_secret' });

    expect(
      verifyWaAgentWebhook({
        secret,
        rawBody,
        timestamp: String(nowSec - 301),
        signatureHeader: sig,
        nowSec,
      }),
    ).toEqual({ ok: false, reason: 'timestamp_out_of_range' });

    expect(
      verifyWaAgentWebhook({
        secret,
        rawBody,
        timestamp: String(nowSec + 301),
        signatureHeader: sig,
        nowSec,
      }),
    ).toEqual({ ok: false, reason: 'timestamp_out_of_range' });

    expect(
      verifyWaAgentWebhook({
        secret,
        rawBody,
        timestamp: 'not-a-timestamp',
        signatureHeader: sig,
        nowSec,
      }),
    ).toEqual({ ok: false, reason: 'invalid_timestamp' });

    expect(
      verifyWaAgentWebhook({
        secret,
        rawBody,
        timestamp,
        signatureHeader: 'v2=deadbeef',
        nowSec,
      }),
    ).toEqual({ ok: false, reason: 'missing_signature' });
  });
});

describe('waAgentWebhookEventSchema & redactWaAgentPayload', () => {
  const fixtureNames = [
    'webhook-test.json',
    'message-received-text.json',
    'message-received-image.json',
    'message-status-sent.json',
    'message-status-delivered.json',
    'message-status-read.json',
    'message-status-failed.json',
  ];

  it.each(fixtureNames)('validates webhook fixture %s', (file) => {
    const parsed = waAgentWebhookEventSchema.safeParse(loadFixture(file));
    expect(parsed.success).toBe(true);
  });

  it('redacts personal data while preserving webhook schema validity', () => {
    const sensitive = {
      id: 'msg_in_real_123',
      type: 'message.received',
      created_at: '2026-10-26T10:00:00.000Z',
      data: {
        message: {
          id: '65f1c0a2b7d4e83a9c1f0b99',
          wamid: 'wamid.HBgMOTE5OTk5ODg4Nzc3FQIAEhgg',
          type: 'location',
          text: 'My secret home address',
          timestamp: '2026-10-26T10:00:00.000Z',
          reply_to_wamid: null,
          location: {
            latitude: 22.5726,
            longitude: 88.3639,
            name: 'Home',
            address: '42 Secret Street',
          },
          contacts: [{ name: { formatted_name: 'Private Contact' } }],
        },
        from: {
          phone: '+919999888777',
          user_id: 'usr_real_999',
          name: 'Real Customer Name',
        },
        to: {
          phone_number_id: '1381511211718233',
        },
        media: {
          id: '65f1c0a2b7d4e83a9c1f0b99',
          type: 'document',
          mime_type: 'application/pdf',
          filename: 'floorplan-secret.pdf',
          url: 'https://api.waagent.in/v1/media/real-secret-id',
        },
      },
    };

    const redacted = redactWaAgentPayload(sensitive);
    expect(redacted.data.from.phone).toBe('+919876543210');
    expect(redacted.data.from.name).toBe('[REDACTED_NAME]');
    expect(redacted.data.from.user_id).toBe('redacted_user_id');
    expect(redacted.data.message.text).toBe('[REDACTED_TEXT]');
    expect(redacted.data.message.location).toEqual({
      latitude: 0,
      longitude: 0,
      name: '[REDACTED_LOCATION]',
      address: '[REDACTED_ADDRESS]',
    });
    expect(redacted.data.message.contacts).toEqual([]);
    expect(redacted.data.media.filename).toBe('redacted-file');
    expect(redacted.data.media.url).toBe('https://api.waagent.in/v1/media/redacted');
    // Original object must not be mutated
    expect(sensitive.data.from.phone).toBe('+919999888777');

    expect(waAgentWebhookEventSchema.safeParse(redacted).success).toBe(true);
  });
});

describe('WaAgentClient', () => {
  const client = new WaAgentClient({
    apiKey: 'wa_live_test_key',
    phoneNumberId: '1381511211718233',
    baseUrl: 'https://api.waagent.in/v1',
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sendTemplate extracts messages[0].message_id, wamid, deduplicated, and formats language object', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse(200, loadFixture('send-text-accepted.json')));

    const sent = await client.sendTemplate({
      to: '9876543210',
      template: { name: 'proposal_share', language: 'en_US' },
      variables: { 'body.1': 'Anita' },
      idempotencyKey: 'req-tpl-1',
    });

    expect(sent).toEqual({
      wamid: 'wamid.HBgMOTE5ODc2NTQzMjEwFQIAERgSN0QxRjhCMzk2NkE1RDcyRTVFAA==',
      messageId: '66f3a1c2e4b0a1d2c3e4f5a6',
      deduplicated: false,
    });

    const [url, init] = fetchSpy.mock.calls[0]!;
    expect(url).toBe('https://api.waagent.in/v1/messages');
    expect((init?.headers as Record<string, string>)['Idempotency-Key']).toBe('req-tpl-1');
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body.to).toBe('+919876543210');
    expect(body.template).toEqual({
      name: 'proposal_share',
      language: { code: 'en_US' },
      variables: { 'body.1': 'Anita' },
    });
  });

  it('sendText sends free-form text, normalizes 10-digit IN numbers, and preserves non-IN E.164', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse(200, loadFixture('send-text-accepted.json')))
      .mockResolvedValueOnce(mockJsonResponse(200, loadFixture('send-text-deduplicated.json')));

    const first = await client.sendText({
      to: '9876543210',
      body: 'Hello Anita',
      idempotencyKey: 'msg-req-1',
    });
    expect(first.deduplicated).toBe(false);
    expect(first.messageId).toBe('66f3a1c2e4b0a1d2c3e4f5a6');

    const second = await client.sendText({
      to: '+14155551234',
      body: 'Hello US customer',
      idempotencyKey: 'msg-req-1',
    });
    expect(second.deduplicated).toBe(true);

    const firstPayload = JSON.parse(String(fetchSpy.mock.calls[0]![1]?.body)) as Record<
      string,
      unknown
    >;
    const secondPayload = JSON.parse(String(fetchSpy.mock.calls[1]![1]?.body)) as Record<
      string,
      unknown
    >;
    expect(firstPayload.type).toBe('text');
    expect(firstPayload.text).toEqual({ body: 'Hello Anita' });
    expect(firstPayload.to).toBe('+919876543210');
    expect(secondPayload.to).toBe('+14155551234');
  });

  it('sendText classifies 409 window errors and 502 refusals as confirmed (uncertain: false)', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse(409, loadFixture('send-text-window-closed.json')))
      .mockResolvedValueOnce(
        mockJsonResponse(409, {
          error: { code: 'SERVICE_WINDOW_NEVER_OPENED', message: 'Never opened' },
        }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(502, {
          error: {
            code: 'MESSAGE_SEND_FAILED',
            message: 'Meta refused',
            meta_code: 131026,
          },
        }),
      );

    await expect(client.sendText({ to: '9876543210', body: 'Hi' })).rejects.toMatchObject({
      name: 'WaAgentError',
      statusCode: 409,
      waCode: 'SERVICE_WINDOW_CLOSED',
      uncertain: false,
    });

    await expect(client.sendText({ to: '9876543210', body: 'Hi' })).rejects.toMatchObject({
      name: 'WaAgentError',
      statusCode: 409,
      waCode: 'SERVICE_WINDOW_NEVER_OPENED',
      uncertain: false,
    });

    await expect(client.sendText({ to: '9876543210', body: 'Hi' })).rejects.toMatchObject({
      name: 'WaAgentError',
      statusCode: 503,
      waCode: 'MESSAGE_SEND_FAILED',
      metaCode: 131026,
      uncertain: false,
    });
  });

  it('sendText classifies network failures and 500 errors as uncertain: true', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('network timeout'))
      .mockResolvedValueOnce(
        mockJsonResponse(500, { error: { code: 'INTERNAL_ERROR', message: 'Boom' } }),
      );

    await expect(client.sendText({ to: '9876543210', body: 'Hi' })).rejects.toMatchObject({
      name: 'WaAgentError',
      statusCode: 503,
      uncertain: true,
    });

    await expect(client.sendText({ to: '9876543210', body: 'Hi' })).rejects.toMatchObject({
      name: 'WaAgentError',
      statusCode: 503,
      waCode: 'INTERNAL_ERROR',
      uncertain: true,
    });
  });

  it('getMessage parses status payload and maps 404 MESSAGE_NOT_FOUND', async () => {
    const fixture = loadFixture('get-message-delivered.json');
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse(200, fixture))
      .mockResolvedValueOnce(
        mockJsonResponse(404, { error: { code: 'MESSAGE_NOT_FOUND', message: 'Not found' } }),
      );

    const status = await client.getMessage('66f3a1c2e4b0a1d2c3e4f5a6');
    expect(status).toEqual(fixture);

    try {
      await client.getMessage('missing-id');
      expect.unreachable('Expected WaAgentError');
    } catch (err) {
      expect(err).toBeInstanceOf(WaAgentError);
      expect(err).toMatchObject({
        statusCode: 404,
        code: 'NOT_FOUND',
        waCode: 'MESSAGE_NOT_FOUND',
        uncertain: false,
      });
    }
  });

  it('Step 6 regression: OTP template send never logs login codes even on provider refusal', async () => {
    const secretCode = '849201';
    const logSpy = vi.spyOn(logger, 'error');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse(502, {
        error: { code: 'MESSAGE_SEND_FAILED', message: 'Meta refused', meta_code: 131026 },
      }),
    );

    await expect(
      client.sendTemplate({
        to: '9876543210',
        template: { id: '6ae3593988c628420cfdea37' },
        variables: { code: secretCode },
      }),
    ).rejects.toBeInstanceOf(WaAgentError);

    expect(logSpy).toHaveBeenCalled();
    const serialized = JSON.stringify(logSpy.mock.calls);
    expect(serialized).not.toContain(secretCode);
  });
});

describe('WaAgentClient templates and media', () => {
  const client = new WaAgentClient({
    apiKey: 'wa_live_test_key',
    phoneNumberId: '1381511211718233',
    baseUrl: 'https://api.waagent.in/v1',
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('includes approved templates from later pages without duplicates', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse(200, {page:1,page_size:2,total:4,templates:[{id:'a'},{id:'b'}]}))
      .mockResolvedValueOnce(mockJsonResponse(200, {page:2,page_size:2,total:4,templates:[{id:'b'},{id:'c',name:'brochure_common'}]}));
    const list = await client.listTemplates({status:'APPROVED'});
    expect(list.map(t=>t.id)).toEqual(['a','b','c']);
    expect(String(spy.mock.calls[1]?.[0])).toContain('?status=APPROVED&page=2');
  });

  it('listTemplates normalises entries, tolerates odd ones and passes the status filter', async () => {
    const spy = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse(200, {
        data: [
          {
            id: 't1',
            name: 'order_invoice',
            language: 'en',
            category: 'UTILITY',
            status: 'APPROVED',
            body_text: 'Hi {{1}}',
            variables: [
              { id: 'body.1', component: 'body', token: '1', kind: 'positional' },
              'button.0.1',
            ],
            header_media: { format: 'document', has_stored_file: false },
          },
          { name: 'no id: skipped' },
          { id: 't2' },
        ],
      }),
    );
    const list = await client.listTemplates({ status: 'APPROVED' });
    expect(String(spy.mock.calls[0]![0])).toBe('https://api.waagent.in/v1/templates?status=APPROVED');
    expect(list).toHaveLength(2);
    expect(list[0]).toMatchObject({
      id: 't1',
      bodyText: 'Hi {{1}}',
      headerMedia: { format: 'DOCUMENT', hasStoredFile: false },
    });
    expect(list[0]!.variables.map((v) => v.id)).toEqual(['body.1', 'button.0.1']);
    expect(list[1]).toMatchObject({ id: 't2', name: 't2', headerMedia: null, variables: [] });
  });

  it('listTemplates reads the preview content: header/footer text, buttons and the stored header', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      mockJsonResponse(200, {
        data: [
          {
            id: 't1',
            name: 'proposal_share_image',
            body_text: 'Hi {{1}}, your proposal {{2}} is ready.',
            header_text: null,
            footer_text: 'Vastu Kitchen',
            header_media: {
              format: 'IMAGE',
              has_stored_file: true,
              preview_url: 'https://api.waagent.in/v1/templates/t1/header',
            },
            buttons: [
              { index: 0, type: 'URL', text: 'View proposal', url: 'https://x.test/p/{{1}}' },
              { index: 1, type: 'PHONE_NUMBER', text: 'Call us', phone_number: '+919000000000' },
              { index: 2, type: 'QUICK_REPLY' },
            ],
          },
          { id: 't2', header_media: { format: 'IMAGE', sample_url: 'https://meta.test/s.jpg' } },
        ],
      }),
    );
    const [a, b] = await client.listTemplates();
    expect(a).toMatchObject({
      footerText: 'Vastu Kitchen',
      headerText: null,
      headerMedia: { format: 'IMAGE', hasStoredFile: true, hasPreview: true, sampleUrl: null },
    });
    expect(a!.buttons).toEqual([
      { index: 0, type: 'URL', text: 'View proposal', url: 'https://x.test/p/{{1}}', phoneNumber: null },
      { index: 1, type: 'PHONE_NUMBER', text: 'Call us', url: null, phoneNumber: '+919000000000' },
    ]);
    expect(b!.headerMedia).toEqual({
      format: 'IMAGE',
      hasStoredFile: false,
      hasPreview: false,
      sampleUrl: 'https://meta.test/s.jpg',
    });
  });

  it('fetchTemplateHeader sends the key to WA AGENT and maps 404 to not found', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('img', { status: 200, headers: { 'content-type': 'image/jpeg' } }))
      .mockResolvedValueOnce(new Response('', { status: 404 }));
    const media = await client.fetchTemplateHeader('t 1');
    expect(String(spy.mock.calls[0]![0])).toBe('https://api.waagent.in/v1/templates/t%201/header');
    expect(media.contentType).toBe('image/jpeg');
    await expect(client.fetchTemplateHeader('t1')).rejects.toMatchObject({ httpStatus: 404 });
  });

  it('listTemplates fails as a service error when the provider refuses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(mockJsonResponse(401, { error: {} }));
    await expect(client.listTemplates()).rejects.toBeInstanceOf(WaAgentError);
  });

  it('sendTemplate puts header_media.link beside variables', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse(200, loadFixture('send-text-accepted.json')));
    await client.sendTemplate({
      to: '+919876543210',
      template: { id: 't1' },
      variables: { 'body.1': 'Anita' },
      headerMediaLink: 'https://files.example.com/a.pdf',
    });
    const payload = JSON.parse(String(spy.mock.calls[0]![1]?.body)) as {
      template: { header_media?: { link: string }; variables: unknown };
    };
    expect(payload.template.header_media).toEqual({ link: 'https://files.example.com/a.pdf' });
    expect(payload.template.variables).toEqual({ 'body.1': 'Anita' });
  });

  it('maps 402 quota, 422 validation and Meta 131026 to confirmed (non-uncertain) errors', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(mockJsonResponse(402, { error: { code: 'QUOTA_EXCEEDED' } }))
      .mockResolvedValueOnce(
        mockJsonResponse(422, { error: { code: 'MESSAGE_VARIABLES_INCOMPLETE', message: 'Missing body.2' } }),
      )
      .mockResolvedValueOnce(
        mockJsonResponse(502, { error: { code: 'MESSAGE_SEND_FAILED', meta_code: 131026 } }),
      );
    const send = () =>
      client.sendTemplate({ to: '+919876543210', template: { id: 't1' }, variables: {} });
    await expect(send()).rejects.toMatchObject({
      statusCode: 402,
      waCode: 'QUOTA_EXCEEDED',
      uncertain: false,
    });
    await expect(send()).rejects.toMatchObject({
      statusCode: 422,
      message: 'Missing body.2',
      uncertain: false,
    });
    await expect(send()).rejects.toMatchObject({
      message: 'This number is not on WhatsApp.',
      metaCode: 131026,
      uncertain: false,
    });
  });

  it('fetchMedia follows the redirect without forwarding the API key', async () => {
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(null, { status: 302, headers: { location: 'https://cdn.example.com/f?sig=1' } }),
      )
      .mockResolvedValueOnce(
        new Response('FILEBYTES', {
          status: 200,
          headers: { 'content-type': 'image/jpeg', 'content-length': '9' },
        }),
      );
    const media = await client.fetchMedia('abc123');
    expect(String(spy.mock.calls[0]![0])).toBe('https://api.waagent.in/v1/media/abc123');
    expect(
      (spy.mock.calls[0]![1]?.headers as Record<string, string>)['Authorization'],
    ).toBe('Bearer wa_live_test_key');
    expect(String(spy.mock.calls[1]![0])).toBe('https://cdn.example.com/f?sig=1');
    expect(spy.mock.calls[1]![1]?.headers).toBeUndefined();
    expect(media.contentType).toBe('image/jpeg');
    expect(media.contentLength).toBe(9);
    const chunks: Buffer[] = [];
    for await (const c of media.stream) chunks.push(Buffer.from(c as Uint8Array));
    expect(Buffer.concat(chunks).toString()).toBe('FILEBYTES');
  });

  it('fetchMedia maps 404/410/413/409 to distinct, non-retryable errors', async () => {
    const cases: Array<[number, string, number]> = [
      [404, 'MEDIA_NOT_FOUND', 404],
      [410, 'MEDIA_GONE', 410],
      [413, 'MEDIA_TOO_LARGE', 413],
      [409, 'META_ACCESS_REVOKED', 503],
    ];
    for (const [httpStatus, waCode, statusCode] of cases) {
      vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: httpStatus }));
      await expect(client.fetchMedia('abc')).rejects.toMatchObject({
        waCode,
        statusCode,
        uncertain: false,
      });
    }
  });

  it('fetchMedia reports a network failure as an uncertain service error', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new Error('offline'));
    await expect(client.fetchMedia('abc')).rejects.toMatchObject({ statusCode: 503, uncertain: true });
  });
});
