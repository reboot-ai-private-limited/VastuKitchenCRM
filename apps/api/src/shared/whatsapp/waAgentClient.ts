import { Readable } from 'node:stream';
import { toE164Phone } from '@vastu/contracts';
import { AppError } from '@/shared/errors/AppError.js';
import { logger } from '@/shared/logging/logger.js';

export interface WaAgentConfig {
  apiKey: string;
  phoneNumberId: string;
  baseUrl: string;
}

/** A template is named by its id (what the WA AGENT portal's "For the API" card shows), or by name + language. */
export type TemplateRef = { id: string } | { name: string; language: string };

export interface SentMessage {
  /** WhatsApp's own id (`wamid…`), for looking up delivery later. */
  wamid: string | null;
  /** WA AGENT's id for the message. */
  messageId: string | null;
  /** True when WA AGENT matched an earlier request with the same Idempotency-Key. */
  deduplicated: boolean;
}

/** One entry of `GET /v1/templates`, normalised. Parsed defensively: only `id` is mandatory. */
export interface WaAgentTemplate {
  id: string;
  name: string;
  language: string;
  category: string;
  status: string;
  bodyText: string | null;
  headerText: string | null;
  footerText: string | null;
  variables: Array<{ id: string; component: string; token: string }>;
  /** Every button in order. Only a URL button carries a variable (`button.<index>.1`). */
  buttons: Array<{
    index: number;
    type: string;
    text: string;
    url: string | null;
    phoneNumber: string | null;
  }>;
  headerMedia: {
    format: 'IMAGE' | 'VIDEO' | 'DOCUMENT';
    hasStoredFile: boolean;
    /** True when `GET /templates/{id}/header` serves the stored file (needs the API key). */
    hasPreview: boolean;
    /** WhatsApp's own sample for a template made in WhatsApp Manager; may expire. */
    sampleUrl: string | null;
  } | null;
}

export interface WaAgentMedia {
  stream: Readable;
  contentType: string;
  contentLength: number | null;
  filename: string | null;
}

export type WaAgentDeliveryStatus = 'queued' | 'sent' | 'delivered' | 'read' | 'failed';

export interface WaAgentMessageStatus {
  /** Meta's wamid. Null if Meta never accepted the message. */
  id: string | null;
  message_id: string;
  status: WaAgentDeliveryStatus;
  to: string;
  type: string;
  template_name: string | null;
  error: { code: number | null; message: string | null } | null;
  created_at: string;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  failed_at: string | null;
}

interface WaAgentApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    meta_code?: number;
    request_id?: string;
  };
}

interface WaAgentSendResponseBody extends WaAgentApiErrorBody {
  messages?: Array<{ id?: string; message_id?: string }>;
  message_id?: string;
  deduplicated?: boolean;
}

const E164_RE = /^\+[1-9]\d{6,14}$/;
const UNCERTAIN_HTTP_STATUSES = new Set([500, 503, 504]);

/**
 * Formats a recipient phone as E.164 with leading `+`. Preserves already-valid E.164 strings
 * (including non-IN/BT/NP country codes) and falls back to `toE164Phone` for local numbers.
 */
export function formatRecipientE164(to: string): string {
  const trimmed = to.trim();
  if (E164_RE.test(trimmed)) return trimmed;
  return toE164Phone(trimmed);
}

function parseRetryAfter(header: string | null): number | null {
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds);
  const dateMs = Date.parse(header);
  if (Number.isFinite(dateMs)) {
    return Math.max(0, Math.ceil((dateMs - Date.now()) / 1000));
  }
  return null;
}

/**
 * Provider error from WA AGENT. `uncertain: true` indicates a timeout, network error, or 5xx
 * where WA AGENT may already have accepted the request and the caller must reconcile before
 * retrying without an idempotency key.
 */
export class WaAgentError extends AppError {
  readonly waCode: string | null;
  readonly httpStatus: number | null;
  readonly metaCode: number | null;
  readonly retryAfterSec: number | null;
  readonly uncertain: boolean;

  constructor(opts: {
    statusCode: number;
    code: AppError['code'];
    message: string;
    waCode?: string | null;
    httpStatus?: number | null;
    metaCode?: number | null;
    retryAfterSec?: number | null;
    uncertain: boolean;
    details?: unknown;
    cause?: unknown;
  }) {
    super({
      statusCode: opts.statusCode,
      code: opts.code,
      message: opts.message,
      details: opts.details,
      cause: opts.cause,
    });
    this.name = 'WaAgentError';
    this.waCode = opts.waCode ?? null;
    this.httpStatus = opts.httpStatus ?? null;
    this.metaCode = opts.metaCode ?? null;
    this.retryAfterSec = opts.retryAfterSec ?? null;
    this.uncertain = opts.uncertain;
  }
}

/**
 * One door to WA AGENT's `/v1/messages` endpoints for templates, free-text replies, and delivery
 * status lookup. Server-side only: the API key never leaves the server.
 */
export class WaAgentClient {
  constructor(private readonly config: WaAgentConfig) {}

  async sendTemplate(input: {
    to: string;
    template: TemplateRef;
    variables: Record<string, string>;
    /** Same key = same message: a retry or a double click sends once. Leave it out for a genuine resend. */
    idempotencyKey?: string;
    /** Your own file for an IMAGE/VIDEO/DOCUMENT header (public https), for this message only. */
    headerMediaLink?: string;
  }): Promise<SentMessage> {
    const headerMedia = input.headerMediaLink
      ? { header_media: { link: input.headerMediaLink } }
      : {};
    const templatePayload =
      'id' in input.template
        ? { id: input.template.id, variables: input.variables, ...headerMedia }
        : {
            name: input.template.name,
            language: { code: input.template.language },
            variables: input.variables,
            ...headerMedia,
          };

    return this.postMessage(
      {
        messaging_product: 'whatsapp',
        phone_number_id: this.config.phoneNumberId,
        to: formatRecipientE164(input.to),
        type: 'template',
        template: templatePayload,
      },
      input.idempotencyKey,
      'template',
    );
  }

  /**
   * Sends a free-form text message within an active 24-hour customer service window.
   * Never logs the message body.
   */
  async sendText(input: {
    to: string;
    body: string;
    idempotencyKey?: string;
  }): Promise<SentMessage> {
    return this.postMessage(
      {
        messaging_product: 'whatsapp',
        phone_number_id: this.config.phoneNumberId,
        to: formatRecipientE164(input.to),
        type: 'text',
        text: { body: input.body },
      },
      input.idempotencyKey,
      'text',
    );
  }

  /** Lists templates (any status unless `status` is given). Never throws on odd entries: skips them. */
  async listTemplates(opts: { status?: string } = {}): Promise<WaAgentTemplate[]> {
    const qs = opts.status ? `?status=${encodeURIComponent(opts.status)}` : '';
    const all = new Map<string, WaAgentTemplate>();
    for (let page = 1; page <= 100; page++) {
      const suffix = page === 1 ? '' : (qs ? '&' : '?') + 'page=' + page;
      const body = await this.templatePage(qs + suffix);
      const before = all.size;
      for (const template of parseTemplates(body)) all.set(template.id, template);
      const meta = body as { page?: number; page_size?: number; total?: number } | null;
      if (meta?.page !== page || !meta.page_size || !meta.total ||
          page * meta.page_size >= meta.total || before === all.size) break;
    }
    return [...all.values()];
  }

  private async templatePage(qs: string): Promise<unknown> {
    let res: Response;
    try {
      res = await fetch(`${this.config.baseUrl}/templates${qs}`, {
        headers: { Authorization: `Bearer ${this.config.apiKey}` },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      logger.error({ err }, 'WA AGENT unreachable during template list');
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'WhatsApp could not be reached right now. Please try again.',
        uncertain: true,
        cause: err,
      });
    }
    const body: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      logger.error({ status: res.status }, 'WA AGENT template list failed');
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'WhatsApp templates could not be loaded right now.',
        httpStatus: res.status,
        uncertain: false,
      });
    }
    return body;
  }

  /**
   * The stored header file (image/video/document) of a template, for a preview. Needs the API key,
   * so the browser never calls WA AGENT: our own route streams it.
   */
  async fetchTemplateHeader(templateId: string): Promise<WaAgentMedia> {
    let res: Response;
    try {
      res = await fetch(`${this.config.baseUrl}/templates/${encodeURIComponent(templateId)}/header`, {
        headers: { Authorization: `Bearer ${this.config.apiKey}` },
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
      });
    } catch (err) {
      logger.error({ err }, 'WA AGENT unreachable during template header download');
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'The template image could not be loaded right now.',
        uncertain: true,
        cause: err,
      });
    }
    if (!res.ok || !res.body) {
      const missing = res.status === 404;
      throw new WaAgentError({
        statusCode: missing ? 404 : 503,
        code: missing ? 'NOT_FOUND' : 'SERVICE_UNAVAILABLE',
        message: missing
          ? 'This template has no stored image.'
          : 'The template image could not be loaded right now.',
        httpStatus: res.status,
        uncertain: false,
      });
    }
    const length = Number(res.headers.get('content-length'));
    return {
      stream: Readable.fromWeb(res.body as never),
      contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      contentLength: Number.isFinite(length) && length > 0 ? length : null,
      filename: null,
    };
  }

  /**
   * Downloads an inbound attachment. Follows the redirect WA AGENT answers with, but never sends
   * the API key to the redirect target.
   */
  async fetchMedia(mediaId: string): Promise<WaAgentMedia> {
    const headers = { Authorization: `Bearer ${this.config.apiKey}` };
    let res: Response;
    try {
      res = await fetch(`${this.config.baseUrl}/media/${encodeURIComponent(mediaId)}`, {
        headers,
        redirect: 'manual',
        signal: AbortSignal.timeout(20_000),
      });
      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get('location');
        if (!location) throw new Error('Redirect without location');
        res = await fetch(new URL(location, this.config.baseUrl), {
          signal: AbortSignal.timeout(30_000),
        });
      }
    } catch (err) {
      logger.error({ err }, 'WA AGENT unreachable during media download');
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'The attachment could not be loaded right now.',
        uncertain: true,
        cause: err,
      });
    }

    if (!res.ok || !res.body) {
      const known: Record<number, [string, number, AppError['code'], string]> = {
        404: ['MEDIA_NOT_FOUND', 404, 'NOT_FOUND', 'Attachment not found.'],
        410: ['MEDIA_GONE', 410, 'NOT_FOUND', 'This attachment is no longer available.'],
        413: ['MEDIA_TOO_LARGE', 413, 'VALIDATION_FAILED', 'This attachment is not ready to download yet.'],
        409: [
          'META_ACCESS_REVOKED',
          503,
          'SERVICE_UNAVAILABLE',
          'WhatsApp access needs to be reconnected.',
        ],
      };
      const hit = known[res.status];
      logger.warn({ status: res.status, waCode: hit?.[0] ?? null }, 'WA AGENT media download refused');
      throw new WaAgentError({
        statusCode: hit?.[1] ?? 503,
        code: hit?.[2] ?? 'SERVICE_UNAVAILABLE',
        message: hit?.[3] ?? 'The attachment could not be loaded right now.',
        waCode: hit?.[0] ?? null,
        httpStatus: res.status,
        uncertain: false,
      });
    }

    const length = Number(res.headers.get('content-length'));
    const disposition = res.headers.get('content-disposition') ?? '';
    const filename = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition)?.[1] ?? null;
    return {
      stream: Readable.fromWeb(res.body as never),
      contentType: res.headers.get('content-type') ?? 'application/octet-stream',
      contentLength: Number.isFinite(length) && length > 0 ? length : null,
      filename: filename ? decodeURIComponent(filename) : null,
    };
  }

  /** Looks up the current delivery state of a sent message by `wamid` or WA AGENT `message_id`. */
  async getMessage(id: string): Promise<WaAgentMessageStatus> {
    let res: Response;
    try {
      res = await fetch(`${this.config.baseUrl}/messages/${encodeURIComponent(id)}`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      logger.error({ err }, 'WA AGENT unreachable during message lookup');
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'WhatsApp could not be reached right now. Please try again.',
        uncertain: true,
        cause: err,
      });
    }

    const body = (await res.json().catch(() => null)) as
      | (WaAgentMessageStatus & WaAgentApiErrorBody)
      | null;

    if (!res.ok) {
      const waCode = body?.error?.code ?? null;
      const metaCode = body?.error?.meta_code ?? null;
      const uncertain = UNCERTAIN_HTTP_STATUSES.has(res.status);
      logger.error(
        { status: res.status, waCode, metaCode, requestId: body?.error?.request_id },
        'WA AGENT message lookup failed',
      );
      if (res.status === 404 || waCode === 'MESSAGE_NOT_FOUND') {
        throw new WaAgentError({
          statusCode: 404,
          code: 'NOT_FOUND',
          message: 'WhatsApp message was not found.',
          waCode,
          httpStatus: res.status,
          metaCode,
          uncertain: false,
        });
      }
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'WhatsApp message status could not be fetched right now.',
        waCode,
        httpStatus: res.status,
        metaCode,
        retryAfterSec: res.status === 429 ? parseRetryAfter(res.headers.get('retry-after')) : null,
        uncertain,
      });
    }

    if (!body || typeof body.message_id !== 'string' || typeof body.status !== 'string') {
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'WhatsApp returned an unexpected status response.',
        httpStatus: res.status,
        uncertain: true,
      });
    }

    return body;
  }

  private async postMessage(
    payload: Record<string, unknown>,
    idempotencyKey: string | undefined,
    kind: 'template' | 'text',
  ): Promise<SentMessage> {
    let res: Response;
    try {
      res = await fetch(`${this.config.baseUrl}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,
          'Content-Type': 'application/json',
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      logger.error({ err, kind }, 'WA AGENT unreachable');
      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message: 'WhatsApp could not be reached right now. Please try again.',
        uncertain: true,
        cause: err,
      });
    }

    const body = (await res.json().catch(() => null)) as WaAgentSendResponseBody | null;
    if (!res.ok) {
      const waCode = body?.error?.code ?? null;
      const metaCode = body?.error?.meta_code ?? null;
      const retryAfterSec =
        res.status === 429 ? parseRetryAfter(res.headers.get('retry-after')) : null;
      const uncertain = UNCERTAIN_HTTP_STATUSES.has(res.status);

      // Never log template variables or message text bodies.
      logger.error(
        {
          status: res.status,
          waCode,
          metaCode,
          requestId: body?.error?.request_id,
          kind,
        },
        'WA AGENT refused a message',
      );

      if (
        res.status === 409 &&
        (waCode === 'SERVICE_WINDOW_CLOSED' || waCode === 'SERVICE_WINDOW_NEVER_OPENED')
      ) {
        throw new WaAgentError({
          statusCode: 409,
          code: 'CONFLICT',
          message:
            'Free-text reply window is closed. Wait for the customer to message again or send an approved template.',
          waCode,
          httpStatus: res.status,
          metaCode,
          uncertain: false,
        });
      }

      if (res.status === 402) {
        throw new WaAgentError({
          statusCode: 402,
          code: 'CONFLICT',
          message: 'The WhatsApp message quota is used up. Upgrade the WA AGENT plan to send more.',
          waCode: waCode ?? 'QUOTA_EXCEEDED',
          httpStatus: res.status,
          metaCode,
          uncertain: false,
        });
      }
      if (res.status === 422 || res.status === 404) {
        throw new WaAgentError({
          statusCode: 422,
          code: 'VALIDATION_FAILED',
          message: body?.error?.message ?? 'WhatsApp refused the message details.',
          waCode,
          httpStatus: res.status,
          metaCode,
          uncertain: false,
        });
      }

      const message =
        waCode === 'TEMPLATE_NOT_SENDABLE'
          ? 'The WhatsApp template is not approved yet.'
          : metaCode === 131026
            ? 'This number is not on WhatsApp.'
            : 'WhatsApp could not send the message. Please try again.';

      throw new WaAgentError({
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
        message,
        waCode,
        httpStatus: res.status,
        metaCode,
        retryAfterSec,
        uncertain,
      });
    }

    const first = body?.messages?.[0];
    return {
      wamid: first?.id ?? null,
      messageId: first?.message_id ?? body?.message_id ?? null,
      deduplicated: Boolean(body?.deduplicated),
    };
  }
}

function str(v: unknown): string | null {
  return typeof v === 'string' && v.length > 0 ? v : null;
}

function parseTemplates(body: unknown): WaAgentTemplate[] {
  const o = body as Record<string, unknown> | null;
  const raw = Array.isArray(body)
    ? body
    : (['data', 'items', 'templates'] as const)
        .map((k) => o?.[k])
        .find((v): v is unknown[] => Array.isArray(v)) ?? [];
  const out: WaAgentTemplate[] = [];
  for (const entry of raw) {
    const t = entry as Record<string, unknown>;
    const id = str(t['id']);
    if (!id) continue;
    const variables = (Array.isArray(t['variables']) ? t['variables'] : [])
      .map((v) => (typeof v === 'string' ? { id: v } : (v as Record<string, unknown>)))
      .map((v) => ({
        id: str(v['id']) ?? '',
        component: str(v['component']) ?? str(v['id'])?.split('.')[0] ?? '',
        token: str(v['token']) ?? '',
      }))
      .filter((v) => v.id);
    const hm = t['header_media'] as Record<string, unknown> | null | undefined;
    const format = str(hm?.['format'])?.toUpperCase() ?? str(t['header_format'])?.toUpperCase();
    const buttons = (Array.isArray(t['buttons']) ? t['buttons'] : [])
      .map((b, i) => {
        const o = (b ?? {}) as Record<string, unknown>;
        return {
          index: typeof o['index'] === 'number' ? o['index'] : i,
          type: (str(o['type']) ?? '').toUpperCase(),
          text: str(o['text']) ?? '',
          url: str(o['url']),
          phoneNumber: str(o['phone_number']),
        };
      })
      .filter((b) => b.text);
    out.push({
      id,
      name: str(t['name']) ?? id,
      language: str(t['language']) ?? 'en',
      category: str(t['category']) ?? '',
      status: str(t['status']) ?? '',
      bodyText: str(t['body_text']) ?? str(t['body']) ?? str(t['text']),
      headerText: str(t['header_text']),
      footerText: str(t['footer_text']),
      variables,
      buttons,
      headerMedia:
        format === 'IMAGE' || format === 'VIDEO' || format === 'DOCUMENT'
          ? {
              format,
              hasStoredFile: hm?.['has_stored_file'] === true,
              hasPreview: hm?.['has_stored_file'] === true && str(hm?.['preview_url']) !== null,
              sampleUrl: str(hm?.['sample_url']),
            }
          : null,
    });
  }
  return out;
}
