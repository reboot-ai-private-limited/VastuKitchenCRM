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
  }): Promise<SentMessage> {
    const templatePayload =
      'id' in input.template
        ? { id: input.template.id, variables: input.variables }
        : {
            name: input.template.name,
            language: { code: input.template.language },
            variables: input.variables,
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

      const message =
        waCode === 'TEMPLATE_NOT_SENDABLE'
          ? 'The WhatsApp template is not approved yet.'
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
