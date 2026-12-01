import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { env } from '@/config/env.js';
import { WaAgentClient, WaAgentError } from '@/shared/whatsapp/waAgentClient.js';
import {
  redactWaAgentPayload,
  verifyWaAgentWebhook,
  waAgentWebhookEventSchema,
} from '@/shared/whatsapp/waAgentWebhook.js';

function printUsage(): void {
  console.warn(`Usage:
  pnpm --filter @vastu/api probe:whatsapp listen [--port 4099] [--path /hooks/whatsapp] [--out <dir>] [--fail-once] [--no-redact]
  pnpm --filter @vastu/api probe:whatsapp send-text --to <phone> --text <message> [--idempotency-key <key>] [--repeat]
  pnpm --filter @vastu/api probe:whatsapp lookup --id <wamid-or-message-id>`);
}

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function hasFlag(args: string[], name: string): boolean {
  return args.includes(name);
}

function createClient(): WaAgentClient {
  if (!env.WA_AGENT_API_KEY || !env.WA_AGENT_PHONE_NUMBER_ID) {
    console.error('WA_AGENT_API_KEY and WA_AGENT_PHONE_NUMBER_ID must be set in apps/api/.env');
    process.exit(1);
  }
  return new WaAgentClient({
    apiKey: env.WA_AGENT_API_KEY,
    phoneNumberId: env.WA_AGENT_PHONE_NUMBER_ID,
    baseUrl: env.WA_AGENT_BASE_URL,
  });
}

function sanitizeFilePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 64);
}

async function runListen(args: string[]): Promise<void> {
  const port = Number(getFlag(args, '--port') ?? '4099');
  const webhookPath = getFlag(args, '--path') ?? '/hooks/whatsapp';
  const outDir = path.resolve(
    getFlag(args, '--out') ?? 'src/shared/whatsapp/fixtures/captured',
  );
  const failOnce = hasFlag(args, '--fail-once');
  const shouldRedact = !hasFlag(args, '--no-redact');
  const secret = env.WA_AGENT_WEBHOOK_SECRET;
  const failedOnceDeliveries = new Set<string>();

  mkdirSync(outDir, { recursive: true });
  if (!secret) {
    console.warn(
      'WARNING: WA_AGENT_WEBHOOK_SECRET is not set; signatures will NOT be verified (set it after creating the webhook).',
    );
  }

  const server = createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    if (req.method !== 'POST' || reqUrl.pathname !== webhookPath) {
      res.writeHead(404, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'Not found' }));
      return;
    }

    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const rawBody = Buffer.concat(chunks);
      const delivery = req.headers['x-waagent-delivery'];
      const eventHeader = req.headers['x-waagent-event'];
      const timestampHeader = req.headers['x-waagent-timestamp'];
      const signatureHeader = req.headers['x-waagent-signature'];

      const deliveryId = typeof delivery === 'string' ? delivery : `unknown-${Date.now()}`;
      const tsStr = typeof timestampHeader === 'string' ? timestampHeader : undefined;
      const sigStr = typeof signatureHeader === 'string' ? signatureHeader : undefined;

      let signatureVerified: boolean | null = null;
      if (secret) {
        const verified = verifyWaAgentWebhook({
          secret,
          rawBody,
          timestamp: tsStr,
          signatureHeader: sigStr,
        });
        signatureVerified = verified.ok;
        if (!verified.ok) {
          console.warn(
            `[webhook] REJECTED delivery=${deliveryId} reason=${verified.reason}`,
          );
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: verified.reason }));
          return;
        }
      }

      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(rawBody.toString('utf8'));
      } catch {
        res.writeHead(400, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Invalid JSON' }));
        return;
      }

      const validated = waAgentWebhookEventSchema.safeParse(parsedJson);
      const eventType = validated.success
        ? validated.data.type
        : typeof eventHeader === 'string'
          ? eventHeader
          : 'unknown';

      const capture = {
        capturedAt: new Date().toISOString(),
        headers: {
          event: typeof eventHeader === 'string' ? eventHeader : null,
          delivery: deliveryId,
          timestamp: tsStr ?? null,
          signatureVerified,
        },
        schemaValid: validated.success,
        payload: shouldRedact ? redactWaAgentPayload(parsedJson) : parsedJson,
      };

      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const fileName = `${stamp}-${sanitizeFilePart(eventType)}-${sanitizeFilePart(deliveryId)}.json`;
      const outPath = path.join(outDir, fileName);
      writeFileSync(outPath, `${JSON.stringify(capture, null, 2)}\n`, 'utf8');

      if (
        validated.success &&
        validated.data.type === 'webhook.test' &&
        validated.data.data.challenge
      ) {
        console.warn(`[webhook] challenge echoed delivery=${deliveryId} saved=${outPath}`);
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ challenge: validated.data.data.challenge }));
        return;
      }

      if (failOnce && !failedOnceDeliveries.has(deliveryId)) {
        failedOnceDeliveries.add(deliveryId);
        console.warn(
          `[webhook] --fail-once returning 500 for type=${eventType} delivery=${deliveryId} saved=${outPath}`,
        );
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Simulated transient error for retry test' }));
        return;
      }

      let summary = `type=${eventType} delivery=${deliveryId}`;
      if (validated.success && validated.data.type === 'message.received') {
        summary += ` message_id=${validated.data.data.message.id} wamid=${validated.data.data.message.wamid} msgType=${validated.data.data.message.type}`;
      } else if (validated.success && validated.data.type === 'message.status') {
        summary += ` message_id=${validated.data.data.message_id} wamid=${validated.data.data.wamid ?? 'null'} status=${validated.data.data.status}`;
      }
      console.warn(`[webhook] 200 OK ${summary} saved=${outPath}`);

      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });

  await new Promise<void>((resolve) => {
    server.listen(port, '127.0.0.1', () => {
      console.warn(
        `Listening for WA AGENT webhooks at http://127.0.0.1:${port}${webhookPath} (saving to ${outDir}, redact=${shouldRedact}, failOnce=${failOnce})`,
      );
      resolve();
    });
  });

  await new Promise<void>(() => {
    // Keep server alive until Ctrl+C.
  });
}

function formatWaError(err: unknown): Record<string, unknown> {
  if (err instanceof WaAgentError) {
    return {
      ok: false,
      error: {
        name: err.name,
        message: err.message,
        statusCode: err.statusCode,
        httpStatus: err.httpStatus,
        waCode: err.waCode,
        metaCode: err.metaCode,
        retryAfterSec: err.retryAfterSec,
        uncertain: err.uncertain,
      },
    };
  }
  return {
    ok: false,
    error: err instanceof Error ? err.message : String(err),
  };
}

async function runSendText(args: string[]): Promise<void> {
  const to = getFlag(args, '--to');
  const text = getFlag(args, '--text');
  if (!to || !text) {
    printUsage();
    process.exit(1);
  }
  const idempotencyKey = getFlag(args, '--idempotency-key') ?? `probe-${randomUUID()}`;
  const repeat = hasFlag(args, '--repeat');
  const client = createClient();

  try {
    const first = await client.sendText({ to, body: text, idempotencyKey });
    const output: Record<string, unknown> = { ok: true, idempotencyKey, first };
    if (repeat) {
      const second = await client.sendText({ to, body: text, idempotencyKey });
      output.second = second;
      output.idempotencyVerified =
        second.deduplicated === true &&
        second.wamid === first.wamid &&
        second.messageId === first.messageId;
    }
    process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
  } catch (err) {
    process.stdout.write(`${JSON.stringify(formatWaError(err), null, 2)}\n`);
    process.exit(1);
  }
}

async function runLookup(args: string[]): Promise<void> {
  const id = getFlag(args, '--id');
  if (!id) {
    printUsage();
    process.exit(1);
  }
  const client = createClient();
  try {
    const status = await client.getMessage(id);
    process.stdout.write(`${JSON.stringify({ ok: true, status }, null, 2)}\n`);
  } catch (err) {
    process.stdout.write(`${JSON.stringify(formatWaError(err), null, 2)}\n`);
    process.exit(1);
  }
}

async function main(): Promise<void> {
  const [, , subcommand, ...args] = process.argv;
  switch (subcommand) {
    case 'listen':
      await runListen(args);
      return;
    case 'send-text':
      await runSendText(args);
      return;
    case 'lookup':
      await runLookup(args);
      return;
    default:
      printUsage();
      process.exit(1);
  }
}

void main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
