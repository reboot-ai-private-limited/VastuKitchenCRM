# WA AGENT Provider Contract & Step 1 Verification Runbook

This document records the live-verified capabilities of WA AGENT (`https://api.waagent.in/v1`) from `GET /v1/openapi.json`, `GET /v1/numbers`, and `GET /v1/templates`, along with the runbook to execute the Step 1 test-phone round trip before implementing the CRM inbox module (Steps 2–5).

## 1. Confirmed Provider Capabilities

| Capability | WA AGENT Support | Details |
|---|---|---|
| Account connectivity | `GET /v1/numbers` | Returns `phone_number_id`, `waba_id`, `phone_number`, `display_name`, `status` (`"connected"`), `sendable` (`true`/`false`). Connected business number: `1381511211718233` (`+91 90885 76170`). |
| Free-text replies | `POST /v1/messages` with `type: "text"` | Payload: `{ messaging_product: "whatsapp", phone_number_id, to, type: "text", text: { body } }` (`body` 1–4096 chars). `to` must be E.164 with leading `+`. |
| 24-hour customer service window | Enforced on `POST /v1/messages` | Outside the 24h window, WA AGENT returns HTTP `409` with `error.code` = `SERVICE_WINDOW_CLOSED` or `SERVICE_WINDOW_NEVER_OPENED`. |
| Send idempotency | `Idempotency-Key` header (max 255 chars) | Retrying `POST /v1/messages` with the same key returns the original `messages[0].id` (`wamid`) and `messages[0].message_id`, plus `deduplicated: true`. |
| Message identifiers | `messages[0].id` and `messages[0].message_id` | Both `wamid` and WA AGENT's internal `message_id` are returned inside `messages[0]` and accepted by `GET /v1/messages/{id}`. |
| Outbound status lookup | `GET /v1/messages/{id}` | Accepts either `wamid` or `message_id`. Status moves monotonically (`queued` -> `sent` -> `delivered` -> `read`, or `failed`), plus `created_at`, `sent_at`, `delivered_at`, `read_at`, `failed_at`, and `error`. |
| Inbound & receipt webhooks | Portal-configured (`API & Webhooks -> Webhooks`) | Supports `webhook.test`, `message.received`, and `message.status` (`sent \| delivered \| read \| failed`). Note: WA AGENT has no REST endpoint for managing webhook URLs (`GET /v1/webhooks` returns 404). |
| Webhook authentication | HMAC-SHA256 signature headers | `X-WAAgent-Event`, `X-WAAgent-Delivery`, `X-WAAgent-Timestamp` (Unix seconds, reject > 5 min drift), `X-WAAgent-Signature` (`v1=<hex>` of HMAC-SHA256 over `${timestamp}.${rawBody}`). Supports comma-separated dual `v1=` values during 24h secret rotation. |
| Challenge & retry behavior | HTTP `2xx` within 10 seconds | Saving a webhook sends `webhook.test` with `data.challenge`; server must answer `2xx` JSON `{"challenge": "<value>"}`. Non-`2xx` or >10s timeout triggers retries carrying the identical `X-WAAgent-Delivery` ID. |
| Template vs API receipts | `message.status` fires for all API sends | **Important:** `message.status` fires for every message sent via `POST /v1/messages` (including OTP and proposal templates), not just inbox replies. Inbound/status handlers must tolerate status events for messages not stored in inbox history (e.g., OTPs must stay out of chat history). |
| Unsupported inbound media | `message.received` includes `message.type` & `media` | Supports `text`, `image`, `video`, `audio`, `document`, `sticker`, `location`, `contacts`, etc. `media.url` requires `Authorization: Bearer <apiKey>` to download (follows a redirect; never forward the key to it). The CRM proxies it at `GET /api/whatsapp/messages/:id/media` and renders images, voice notes, video and documents. Provider errors: 404 not on account, 410 gone, 413 >16 MB not stored yet, 409 `META_ACCESS_REVOKED` (reconnect the number). |

## 2. Existing Bugs Found & Fixed in Step 1

1. **`apps/api/src/scripts/check-whatsapp.ts`**:
   - Previously checked `mine.status !== 'sendable'`, whereas `/v1/numbers` returns `status: "connected"` and `sendable: true`.
   - Previously expected `template.variables` to be `string[]`, whereas `/v1/templates` returns objects `{ id, component, buttonIndex, token, kind }`.
   - Now also validates `GET /v1/openapi.json` for `type: "text"`, `Idempotency-Key`, `GET /messages/{id}`, and webhooks.
2. **`apps/api/src/shared/whatsapp/waAgentClient.ts`**:
   - Previously read `body?.message_id` instead of `body?.messages?.[0]?.message_id`, causing `messageId` to always be `null`.
   - Previously passed `template.language` as a raw string when sending by template name instead of `{ code: language }`.
   - Extended with `WaAgentError` (distinguishing confirmed refusals `uncertain: false` from timeouts/5xx `uncertain: true`), `sendText()`, and `getMessage()`.

## 3. Contract Fixtures & Shared Helpers

- Client: `apps/api/src/shared/whatsapp/waAgentClient.ts`
- Webhook verifier, schemas, & PII redactor: `apps/api/src/shared/whatsapp/waAgentWebhook.ts`
- Contract fixtures: `apps/api/src/shared/whatsapp/fixtures/*.json`
- Unit tests: `apps/api/src/shared/whatsapp/waAgent.test.ts`

## 4. Live Test-Phone Round-Trip Runbook

Run these steps with a consenting test mobile phone to complete the acceptance check in `tasks/todo.md`:

1. **Verify account & capabilities (read-only)**:
   ```bash
   pnpm --filter @vastu/api check:whatsapp
   ```
   Confirm all checks pass (`connected` number, approved templates, two-way inbox capabilities).

2. **Start the local webhook capture listener and expose it via HTTPS tunnel**:
   ```bash
   pnpm --filter @vastu/api probe:whatsapp listen --port 4099 --path /hooks/whatsapp
   ```
   Expose port `4099` with an HTTPS tunnel (e.g., `cloudflared tunnel --url http://127.0.0.1:4099` or `ngrok http 4099`).

3. **Register webhook & signing secret in WA AGENT portal**:
   - Open WA AGENT portal -> **API & Webhooks -> Webhooks** and register `https://<tunnel-host>/hooks/whatsapp` subscribed to `message.received` and `message.status`.
   - Confirm the listener logs `[webhook] challenge echoed`.
   - Copy the signing secret into `apps/api/.env` as `WA_AGENT_WEBHOOK_SECRET=...`, then restart `probe:whatsapp listen` so signature verification is active.
   - Click **Send test event** in the portal and confirm `[webhook] 200 OK` with `signatureVerified: true`.

4. **Test inbound message from test phone**:
   - From the test phone, send a WhatsApp text message (and optionally an image/sticker) to `+91 90885 76170`.
   - Confirm the listener logs `type=message.received` and writes a redacted JSON capture into `apps/api/src/shared/whatsapp/fixtures/captured/`.

5. **Test outbound reply, idempotency, and receipts**:
   ```bash
   pnpm --filter @vastu/api probe:whatsapp send-text --to +91<test-phone> --text "Step 1 round-trip test reply" --repeat
   ```
   - Confirm `idempotencyVerified: true` and that only **one** message arrives on the test phone.
   - Read the message on the test phone and confirm `message.status` events (`sent`, `delivered`, `read`) arrive at the listener.
   - Look up the message by ID or `wamid`:
     ```bash
     pnpm --filter @vastu/api probe:whatsapp lookup --id <wamid-or-messageId>
     ```

6. **Test webhook retry behavior (`--fail-once`)**:
   - Restart the listener with `--fail-once`:
     ```bash
     pnpm --filter @vastu/api probe:whatsapp listen --port 4099 --path /hooks/whatsapp --fail-once
     ```
   - Trigger **Send test event** or send a message from the test phone.
   - Confirm the first delivery receives HTTP `500` and WA AGENT retries with the **same** `X-WAAgent-Delivery` ID, which succeeds with `200 OK`.

7. **Test closed 24h window refusal**:
   - Call `send-text` against a consenting test number that has not messaged in >24 hours (or never messaged) and confirm structured `WaAgentError` with `httpStatus: 409`, `uncertain: false`, and `waCode: "SERVICE_WINDOW_CLOSED"` or `"SERVICE_WINDOW_NEVER_OPENED"`.
