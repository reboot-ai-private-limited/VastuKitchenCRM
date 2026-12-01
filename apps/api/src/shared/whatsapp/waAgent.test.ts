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
