import { env } from '@/config/env.js';

/**
 * Verifies the WhatsApp (WA AGENT) setup with the values in `.env`, WITHOUT sending any message:
 *   pnpm --filter @vastu/api check:whatsapp
 *
 * Checks the key works, that the sending number is on the account and sendable, that the login-code
 * and proposal templates exist, are APPROVED, and expose the slots the app fills (`code`; `body.1`,
 * `body.2`, `body.3`, `button.0.1`), and that the WA AGENT OpenAPI spec exposes the two-way inbox
 * operations (`text` sends, `Idempotency-Key`, `GET /messages/{id}`, and webhooks). Exits non-zero
 * on a failure.
 */
let failures = 0;
const ok = (label: string, detail = '') =>
  console.warn(`  ok    ${label}${detail ? `  (${detail})` : ''}`);
const bad = (label: string, detail = '') => {
  failures++;
  console.warn(`  FAIL  ${label}${detail ? `  (${detail})` : ''}`);
};

interface Template {
  id: string;
  name?: string;
  language?: string;
  status?: string;
  category?: string;
  variables?: Array<string | { id?: string }>;
}
interface Num {
  phone_number_id?: string;
  status?: string;
  sendable?: boolean;
  phone_number?: string;
  display_phone_number?: string;
  display_name?: string;
}

interface OpenApiSpec {
  paths?: {
    '/messages'?: {
      post?: {
        parameters?: Array<{ name?: string; in?: string }>;
        requestBody?: {
          content?: {
            'application/json'?: {
              schema?: {
                properties?: {
                  type?: { enum?: string[] };
                };
              };
            };
          };
        };
      };
    };
    '/messages/{id}'?: { get?: unknown };
    '/media/{id}'?: { get?: unknown };
  };
  webhooks?: Record<string, unknown>;
}

const base = env.WA_AGENT_BASE_URL;
const headers = { Authorization: `Bearer ${env.WA_AGENT_API_KEY}` };
const asList = <T>(body: unknown): T[] => {
  if (Array.isArray(body)) return body as T[];
  const o = body as { data?: unknown; items?: unknown; templates?: unknown; numbers?: unknown };
  for (const v of [o?.data, o?.items, o?.templates, o?.numbers])
    if (Array.isArray(v)) return v as T[];
  return [];
};

async function get(path: string): Promise<{ status: number; body: unknown }> {
  const res = await fetch(`${base}${path}`, { headers, signal: AbortSignal.timeout(15_000) });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function main() {
  console.warn(`WA AGENT at ${base}\n`);
  if (!env.WA_AGENT_API_KEY) {
    bad('WA_AGENT_API_KEY is not set', 'put the wa_live_… key in apps/api/.env');
    return;
  }

  console.warn('Sending number');
  const nums = await get('/numbers');
  if (nums.status !== 200) bad('GET /numbers', `HTTP ${nums.status}: the key is wrong or revoked`);
  else {
    const list = asList<Num>(nums.body);
    const mine = list.find((n) => n.phone_number_id === env.WA_AGENT_PHONE_NUMBER_ID);
    if (!env.WA_AGENT_PHONE_NUMBER_ID) bad('WA_AGENT_PHONE_NUMBER_ID is not set');
    else if (!mine)
      bad(
        'phone number id not on this account',
        `set it to one of: ${list.map((n) => n.phone_number_id).join(', ') || '(none)'}`,
      );
    else if (
      mine.sendable === false ||
      (mine.sendable === undefined &&
        mine.status &&
        mine.status !== 'connected' &&
        mine.status !== 'sendable')
    )
      bad('number cannot send right now', `status ${mine.status ?? 'unknown'}`);
    else {
      const phoneLabel = mine.phone_number ?? mine.display_phone_number ?? mine.phone_number_id;
      const detail = mine.display_name ? `${phoneLabel} · ${mine.display_name}` : phoneLabel;
      ok('number is connected and sendable', detail);
    }
  }

  console.warn('\nTemplates');
  const tpls = await get('/templates');
  if (tpls.status !== 200) {
    bad('GET /templates', `HTTP ${tpls.status}`);
  } else {
    const templates = asList<Template>(tpls.body);
    const check = (
      label: string,
      id: string | undefined,
      name: string | undefined,
      slots: string[],
    ) => {
      const t = templates.find((x) => (id ? x.id === id : x.name === name));
      if (!id && !name)
        return bad(`${label}: no template configured`, 'set its *_TEMPLATE_ID in .env');
      if (!t) return bad(`${label}: template not found`, id ?? name);
      if (t.status !== 'APPROVED') return bad(`${label}: not approved yet`, `status ${t.status}`);
      ok(`${label}: approved`, `${t.name} · ${t.language} · ${t.category}`);
      const have = new Set(
        (t.variables ?? [])
          .map((v) => (typeof v === 'string' ? v : (v.id ?? '')))
          .filter(Boolean),
      );
      if (have.size > 0) {
        const missing = slots.filter((s) => !have.has(s));
        if (missing.length > 0) bad(`${label}: missing slots`, missing.join(', '));
        else ok(`${label}: slots match`, slots.join(', '));
      }
    };
    check('Login code', env.WA_AGENT_OTP_TEMPLATE_ID, env.WA_AGENT_OTP_TEMPLATE, ['code']);
    check('Proposal link', env.WA_AGENT_PROPOSAL_TEMPLATE_ID, env.WA_AGENT_PROPOSAL_TEMPLATE, [
      'body.1',
      'body.2',
      'body.3',
      'button.0.1',
    ]);
  }

  console.warn('\nTwo-way inbox capabilities');
  const specRes = await get('/openapi.json');
  if (specRes.status !== 200) {
    bad('GET /openapi.json', `HTTP ${specRes.status}`);
  } else {
    const spec = specRes.body as OpenApiSpec;
    const postMessages = spec.paths?.['/messages']?.post;
    const types =
      postMessages?.requestBody?.content?.['application/json']?.schema?.properties?.type?.enum ?? [];
    if (types.includes('text')) ok('POST /messages supports type=text');
    else bad('POST /messages missing type=text');

    const hasIdempotency = (postMessages?.parameters ?? []).some(
      (p) => p.name?.toLowerCase() === 'idempotency-key' && p.in === 'header',
    );
    if (hasIdempotency) ok('POST /messages supports Idempotency-Key');
    else bad('POST /messages missing Idempotency-Key header');

    if (spec.paths?.['/messages/{id}']?.get) ok('GET /messages/{id} lookup available');
    else bad('GET /messages/{id} lookup missing');

    if (spec.paths?.['/media/{id}']?.get) ok('GET /media/{id} attachment download available');
    else bad('GET /media/{id} missing (inbound attachments cannot be shown)');

    const webhookNames = Object.keys(spec.webhooks ?? {});
    const requiredWebhooks = ['webhook.test', 'message.received', 'message.status'];
    const missingWebhooks = requiredWebhooks.filter((w) => !webhookNames.includes(w));
    if (missingWebhooks.length === 0) {
      ok('webhooks documented', requiredWebhooks.join(', '));
    } else {
      bad('webhooks missing from spec', missingWebhooks.join(', '));
    }
  }

  console.warn(
    `\nNote: WA_AGENT_WEBHOOK_SECRET is ${env.WA_AGENT_WEBHOOK_SECRET ? 'configured' : 'not set (required once a webhook URL is registered)'}.`,
  );
}

void main()
  .catch((err) => bad('could not reach WA AGENT', err instanceof Error ? err.message : String(err)))
  .finally(() => {
    console.warn(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) FAILED.`);
    process.exit(failures === 0 ? 0 : 1);
  });
