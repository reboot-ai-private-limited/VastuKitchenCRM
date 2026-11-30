import { createPrivateKey, sign, type KeyObject } from 'node:crypto';
import http2 from 'node:http2';
import { logger } from '@/shared/logging/logger.js';
import type { PushMessage, PushResult, PushSenderPort } from '../domain/pushSender.port.js';

export interface ApnsConfig {
  /** The .p8 key: PEM (real or literal "\n" line breaks) or base64 of the file. */
  keyP8: string;
  keyId: string;
  teamId: string;
  bundleId: string;
  /** true → api.push.apple.com (TestFlight / App Store), false → sandbox (development builds). */
  production: boolean;
}

/**
 * APNs reasons that mean "this token will never work here again". BadDeviceToken is also what a
 * sandbox token gets from the production server, so a wrong APNS_PRODUCTION shows up as pruned
 * iOS devices (logged below), fixed by the phone registering again after the env is corrected.
 * DeviceTokenNotForTopic is NOT here: it means APNS_BUNDLE_ID is wrong, and pruning would wipe
 * every iPhone over a config mistake.
 */
const DEAD_REASONS = new Set(['BadDeviceToken', 'Unregistered']);
/** Apple accepts a provider JWT for an hour and rejects refreshing it more than every 20 minutes. */
const JWT_TTL_MS = 50 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 10_000;
/** APNs limits: apns-collapse-id ≤ 64 bytes; device tokens are hex. */
const MAX_COLLAPSE_BYTES = 64;
const HEX_TOKEN = /^[0-9a-f]{32,200}$/i;

const b64url = (b: Buffer | string) => Buffer.from(b).toString('base64url');

export function parseP8(raw: string): KeyObject {
  const text = raw.trim();
  const pem = text.includes('BEGIN PRIVATE KEY')
    ? text.replace(/\\n/g, '\n')
    : Buffer.from(text, 'base64').toString('utf8');
  return createPrivateKey(pem);
}

/** Apple's payload: the alert under `aps`, our deep-link keys at the top level (as on Android). */
export function apnsPayload(message: PushMessage): string {
  return JSON.stringify({
    aps: {
      alert: { title: message.title, body: message.body },
      sound: 'default',
      'thread-id': message.channelId,
    },
    ...message.data,
  });
}

export class ApnsPushSender implements PushSenderPort {
  private readonly key: KeyObject;
  private readonly origin: string;
  private session: http2.ClientHttp2Session | null = null;
  private jwt: { token: string; at: number } | null = null;

  constructor(private readonly config: ApnsConfig) {
    // Fails at boot (not at the first push) when the key is malformed.
    this.key = parseP8(config.keyP8);
    this.origin = config.production
      ? 'https://api.push.apple.com'
      : 'https://api.sandbox.push.apple.com';
  }

  async send(tokens: string[], message: PushMessage): Promise<PushResult> {
    const invalidTokens: string[] = [];
    const body = apnsPayload(message);
    await Promise.all(
      tokens.map(async (token) => {
        if (!HEX_TOKEN.test(token)) {
          invalidTokens.push(token);
          return;
        }
        try {
          const res = await this.post(token, body, message.collapseKey);
          if (res.status === 200) return;
          const reason = parseReason(res.body);
          if (res.status === 403 && reason === 'ExpiredProviderToken') this.jwt = null;
          if (res.status === 410 || DEAD_REASONS.has(reason)) {
            logger.warn(
              { reason, production: this.config.production },
              'apns token rejected; device removed (if every iOS device fails, check APNS_PRODUCTION)',
            );
            invalidTokens.push(token);
          } else {
            logger.error({ status: res.status, reason }, 'apns send failed (token kept)');
          }
        } catch (err) {
          logger.error({ err: String(err) }, 'apns request failed (token kept)');
        }
      }),
    );
    return { invalidTokens };
  }

  private post(
    token: string,
    body: string,
    collapseKey: string | undefined,
  ): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const headers: http2.OutgoingHttpHeaders = {
        ':method': 'POST',
        ':path': `/3/device/${token}`,
        authorization: `bearer ${this.providerToken()}`,
        'apns-topic': this.config.bundleId,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'content-type': 'application/json',
      };
      if (collapseKey) {
        headers['apns-collapse-id'] = Buffer.from(collapseKey)
          .subarray(0, MAX_COLLAPSE_BYTES)
          .toString();
      }
      const req = this.client().request(headers);
      req.setTimeout(REQUEST_TIMEOUT_MS, () => req.close(http2.constants.NGHTTP2_CANCEL));
      let status = 0;
      let data = '';
      req.on('response', (h) => (status = Number(h[':status'])));
      req.setEncoding('utf8');
      req.on('data', (chunk: string) => (data += chunk));
      req.on('end', () => resolve({ status, body: data }));
      req.on('error', reject);
      req.on('close', () => {
        if (status === 0) reject(new Error('apns request closed without a response'));
      });
      req.end(body);
    });
  }

  /** One long-lived HTTP/2 connection, as Apple asks; reopened when it drops. */
  private client(): http2.ClientHttp2Session {
    if (this.session && !this.session.closed && !this.session.destroyed) return this.session;
    const session = http2.connect(this.origin);
    session.on('error', (err) => logger.warn({ err: String(err) }, 'apns connection error'));
    session.on('close', () => {
      if (this.session === session) this.session = null;
    });
    session.on('goaway', () => {
      if (this.session === session) this.session = null;
    });
    // Not unref'd: an in-flight push must keep a script alive (server shutdown calls process.exit).
    // An idle connection is closed after 10 minutes and reopened on the next push.
    session.setTimeout(10 * 60 * 1000, () => session.close());
    this.session = session;
    return session;
  }

  /** ES256 JWT signed with the .p8 key, reused for 50 minutes. */
  private providerToken(): string {
    const now = Date.now();
    if (this.jwt && now - this.jwt.at < JWT_TTL_MS) return this.jwt.token;
    const header = b64url(JSON.stringify({ alg: 'ES256', kid: this.config.keyId }));
    const claims = b64url(JSON.stringify({ iss: this.config.teamId, iat: Math.floor(now / 1000) }));
    const signature = sign('sha256', Buffer.from(`${header}.${claims}`), {
      key: this.key,
      dsaEncoding: 'ieee-p1363',
    });
    const token = `${header}.${claims}.${b64url(signature)}`;
    this.jwt = { token, at: now };
    return token;
  }
}

function parseReason(body: string): string {
  try {
    return String((JSON.parse(body) as { reason?: unknown }).reason ?? '');
  } catch {
    return '';
  }
}
