import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';

export type WebhookVerifyFailureReason =
  | 'missing_secret'
  | 'invalid_timestamp'
  | 'timestamp_out_of_range'
  | 'missing_signature'
  | 'signature_mismatch';

export type WebhookVerifyResult =
  | { ok: true }
  | { ok: false; reason: WebhookVerifyFailureReason };

/**
 * Verifies a WA AGENT webhook request using the raw request bytes, `X-WAAgent-Timestamp`, and
 * `X-WAAgent-Signature` (`v1=<hex>` or comma-separated `v1=...` values during 24h secret rotation).
 */
export function verifyWaAgentWebhook(input: {
  secret: string;
  rawBody: string | Buffer;
  timestamp: string | undefined;
  signatureHeader: string | undefined;
  nowSec?: number;
  maxAgeSec?: number;
}): WebhookVerifyResult {
  if (!input.secret) {
    return { ok: false, reason: 'missing_secret' };
  }

  const tsRaw = input.timestamp?.trim();
  if (!tsRaw || !/^\d+$/.test(tsRaw)) {
    return { ok: false, reason: 'invalid_timestamp' };
  }

  const ts = Number(tsRaw);
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000);
  const maxAgeSec = input.maxAgeSec ?? 300;
  if (!Number.isSafeInteger(ts) || Math.abs(nowSec - ts) > maxAgeSec) {
    return { ok: false, reason: 'timestamp_out_of_range' };
  }

  const candidates = (input.signatureHeader ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part.startsWith('v1='))
    .map((part) => part.slice(3))
    .filter((hex) => /^[0-9a-f]+$/i.test(hex) && hex.length % 2 === 0);

  if (candidates.length === 0) {
    return { ok: false, reason: 'missing_signature' };
  }

  const expectedHex = createHmac('sha256', input.secret)
    .update(`${tsRaw}.`)
    .update(input.rawBody)
    .digest('hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  for (const candidate of candidates) {
    const candidateBuf = Buffer.from(candidate, 'hex');
    if (candidateBuf.length === expectedBuf.length && timingSafeEqual(candidateBuf, expectedBuf)) {
      return { ok: true };
    }
  }

  return { ok: false, reason: 'signature_mismatch' };
}

/** Computes a WA AGENT `X-WAAgent-Signature` header (`v1=<hex>`) for tests and local replay. */
export function signWaAgentWebhook(input: {
  secret: string;
  rawBody: string | Buffer;
  timestamp: number | string;
}): string {
  const hex = createHmac('sha256', input.secret)
    .update(`${String(input.timestamp)}.`)
    .update(input.rawBody)
    .digest('hex');
  return `v1=${hex}`;
}

export const waAgentWebhookTestEventSchema = z.object({
  id: z.string().min(1),
  type: z.literal('webhook.test'),
  created_at: z.string().min(1),
  data: z.object({
    message: z.string().optional(),
    challenge: z.string().optional(),
  }),
});

export const waAgentMessageReceivedEventSchema = z.object({
  id: z.string().min(1),
  type: z.literal('message.received'),
  created_at: z.string().min(1),
  data: z.object({
    message: z.object({
      id: z.string().min(1),
      wamid: z.string().min(1),
      type: z.string().min(1),
      text: z.string().nullable().optional(),
      timestamp: z.string().min(1),
      reply_to_wamid: z.string().nullable().optional(),
      location: z
        .object({
          latitude: z.number(),
          longitude: z.number(),
          name: z.string().nullable().optional(),
          address: z.string().nullable().optional(),
        })
        .nullable()
        .optional(),
      contacts: z.array(z.record(z.unknown())).nullable().optional(),
    }),
    from: z.object({
      phone: z.string().nullable().optional(),
      user_id: z.string().nullable().optional(),
      name: z.string().nullable().optional(),
    }),
    to: z.object({
      phone_number_id: z.string().min(1),
    }),
    media: z
      .object({
        id: z.string().min(1),
        type: z.string().min(1),
        mime_type: z.string().nullable().optional(),
        filename: z.string().nullable().optional(),
        url: z.string().url(),
      })
      .nullable()
      .optional(),
  }),
});

export const waAgentMessageStatusEventSchema = z.object({
  id: z.string().min(1),
  type: z.literal('message.status'),
  created_at: z.string().min(1),
  data: z.object({
    message_id: z.string().min(1),
    wamid: z.string().nullable().optional(),
    status: z.enum(['sent', 'delivered', 'read', 'failed']),
    timestamp: z.string().min(1),
    recipient: z.object({
      phone: z.string().nullable().optional(),
      user_id: z.string().nullable().optional(),
    }),
    error: z
      .object({
        code: z.number().int().nullable().optional(),
        title: z.string().nullable().optional(),
      })
      .nullable()
      .optional(),
  }),
});

export const waAgentWebhookEventSchema = z.discriminatedUnion('type', [
  waAgentWebhookTestEventSchema,
  waAgentMessageReceivedEventSchema,
  waAgentMessageStatusEventSchema,
]);

export type WaAgentWebhookTestEvent = z.infer<typeof waAgentWebhookTestEventSchema>;
export type WaAgentMessageReceivedEvent = z.infer<typeof waAgentMessageReceivedEventSchema>;
export type WaAgentMessageStatusEvent = z.infer<typeof waAgentMessageStatusEventSchema>;
export type WaAgentWebhookEvent = z.infer<typeof waAgentWebhookEventSchema>;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function redactPhoneString(phone: string): string {
  const trimmed = phone.trim();
  if (trimmed.startsWith('+91')) return '+919876543210';
  const match = /^(\+[1-9]\d{0,2})(\d{4,})$/.exec(trimmed);
  if (match && match[1] && match[2]) {
    const prefix = match[1];
    const restLen = match[2].length;
    return `${prefix}${'0'.repeat(Math.max(1, restLen - 2))}10`;
  }
  return '+919876543210';
}

function redactParty(party: Record<string, unknown>): void {
  if (typeof party.phone === 'string') {
    party.phone = redactPhoneString(party.phone);
  }
  if (typeof party.user_id === 'string') {
    party.user_id = 'redacted_user_id';
  }
  if (typeof party.name === 'string') {
    party.name = '[REDACTED_NAME]';
  }
}

/**
 * Deep-clones a WA AGENT webhook or API payload and deterministically redacts personal data
 * (phones, profile names, message text, locations, contact cards, media URLs/filenames) while
 * keeping the payload valid against WA AGENT's schemas for safe test fixtures.
 */
export function redactWaAgentPayload<T>(payload: T): T {
  const cloned = structuredClone(payload);
  if (!isPlainRecord(cloned)) return cloned;

  const root = cloned as Record<string, unknown>;
  if (typeof root.to === 'string') {
    root.to = redactPhoneString(root.to);
  }

  const data = isPlainRecord(root.data) ? root.data : root;

  if (isPlainRecord(data.from)) {
    redactParty(data.from);
  }
  if (isPlainRecord(data.recipient)) {
    redactParty(data.recipient);
  }

  if (isPlainRecord(data.message)) {
    if (typeof data.message.text === 'string') {
      data.message.text = '[REDACTED_TEXT]';
    }
    if (isPlainRecord(data.message.location)) {
      data.message.location = {
        latitude: 0,
        longitude: 0,
        name: '[REDACTED_LOCATION]',
        address: '[REDACTED_ADDRESS]',
      };
    }
    if (Array.isArray(data.message.contacts)) {
      data.message.contacts = [];
    }
  }

  if (isPlainRecord(data.media)) {
    if (typeof data.media.filename === 'string') {
      data.media.filename = 'redacted-file';
    }
    if (typeof data.media.url === 'string') {
      data.media.url = 'https://api.waagent.in/v1/media/redacted';
    }
  }

  return cloned;
}
