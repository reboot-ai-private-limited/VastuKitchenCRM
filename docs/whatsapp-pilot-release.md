# WhatsApp Web Inbox — Pilot Rehearsal & Release Runbook (Step 6)

This runbook covers pre-release verification, live rehearsal with two staff accounts and a consenting customer phone, operational monitoring, and emergency rollback controls.

## 1. Environment & Operational Controls

| Variable (`apps/api/.env`) | Default | Purpose |
|---|---|---|
| `WA_AGENT_API_KEY` | *(required)* | Server-side WA AGENT bearer key (`wa_live_...`). Never exposed to browsers. |
| `WA_AGENT_PHONE_NUMBER_ID` | *(required)* | Connected WA AGENT business number ID (`1381511211718233`). |
| `WA_AGENT_WEBHOOK_SECRET` | *(required)* | HMAC-SHA256 signing secret from WA AGENT portal (**API & Webhooks -> Webhooks**). |
| `WHATSAPP_PILOT_ADMIN_ONLY` | `false` | Set `true` to restrict `/api/whatsapp/*` staff routes to `ADMIN` accounts only during initial pilot rollout. |
| `WHATSAPP_OUTBOUND_ENABLED` | `true` | **Emergency pause switch**: set `false` and restart the API to pause all outbound inbox replies (`503`) while `POST /api/whatsapp/webhook` continues persisting inbound customer messages. |

## 2. Pre-Flight Automated Checks

Run before enabling the webhook or opening the inbox to pilot staff:

```bash
pnpm --filter @vastu/api check:whatsapp
pnpm --filter @vastu/api exec vitest run src/shared/whatsapp/ src/modules/whatsapp/
pnpm --filter @vastu/web exec vitest run lib/whatsapp-inbox.test.ts
```

Confirm:
- `check:whatsapp` exits `0` (business number connected/sendable, `reboot_otp` & `proposal_share` approved with matching slots, two-way inbox OpenAPI capabilities present).
- All unit and route tests pass.

## 3. Live Pilot Rehearsal Script

Use **one consenting customer phone** (mapped to a test lead assigned to **Salesperson A**) and **two staff browsers** (Browser 1: **Admin** or **Salesperson A**; Browser 2: **Salesperson B**, unassigned).

### A. Two-Way Exchange & Two-Browser Sync
1. Register `https://<api-host>/api/whatsapp/webhook` in WA AGENT portal for `message.received` and `message.status`; copy the signing secret into `WA_AGENT_WEBHOOK_SECRET` and restart the API.
2. From the customer phone, send a text message and an image/sticker to the business number.
3. Confirm in **Salesperson A's** browser:
   - The conversation appears once with `unreadCount: 1` (or `2`) and the media message shows as `[Image]` / `[Sticker]`.
   - Opening the thread clears Salesperson A's unread badge while **Admin's** unread badge remains intact.
4. Reply from **Salesperson A's** composer (double-click Send rapidly) -> confirm only **one** message arrives on the customer phone and delivery ticks advance (`sent` -> `delivered` -> `read`) as the customer opens it.
5. Reload the page and restart the API -> confirm full history and delivery ticks remain intact with no duplicates.
6. Confirm in **Salesperson B's** browser:
   - Searching by the customer's name or phone returns **0** results.
   - Directly requesting `GET /api/whatsapp/conversations/<id>/messages` returns `404`.
7. Send a message from an **unknown phone** (no CRM lead) -> confirm only **Admin** sees it with the `Unmatched` badge.

### B. Failure Modes & Edge Cases
1. **Closed 24-hour reply window**: open a conversation whose last inbound message is >24 hours old -> confirm the composer is disabled and `POST /api/whatsapp/conversations/:id/messages` returns `409 CONFLICT`.
2. **Unavailable provider / timeout**: temporarily point `WA_AGENT_BASE_URL` to an unreachable local port on a staging instance and send a reply -> confirm the message is recorded as `uncertain` with an amber warning notice and no automatic duplicate send occurs.
3. **Reconnect**: restore network / reload both browsers -> confirm both browsers converge to the same conversation list and message history.

### C. Existing Template Regression & Secret Hygiene
1. Request an **OTP login code** and send a **Proposal WhatsApp link** from the CRM.
2. Confirm both templates deliver normally on the recipient phone.
3. Confirm **no login code** appears in:
   - `whatsapp_conversations` or `whatsapp_messages` (even after `message.status` webhooks arrive for the OTP send).
   - API structured logs (`logger.error` / `logger.warn` only log `{ status, waCode, metaCode, requestId, kind }`).

### D. Emergency Pause & Rollback Rehearsal
1. Set `WHATSAPP_OUTBOUND_ENABLED=false` and restart the API.
2. Attempt to send a reply from the composer -> confirm `503` error and draft text is preserved.
3. Send a new message from the customer phone -> confirm `POST /api/whatsapp/webhook` still returns `200 OK` and the inbound message appears in the CRM inbox.
4. Restore `WHATSAPP_OUTBOUND_ENABLED=true` and restart.

## 4. Monitoring & Detection Signals

Watch API logs for these structured events:
- `Rejected unauthenticated WA AGENT webhook` (`warn`, includes `reason`, `delivery`) — invalid/stale webhook signature or secret mismatch.
- `Invalid WA AGENT webhook payload` (`warn`, includes `issues`) — schema mismatch from provider.
- `WhatsApp outbound reply confirmed failed` (`warn`, includes `conversationId`, `messageId`, `senderUserId`, `errorCode`) — provider/Meta refusal.
- `WhatsApp outbound reply outcome uncertain` (`error`, includes `conversationId`, `messageId`, `senderUserId`, `errorCode`) — timeout or 5xx requiring status check before resending.

## 5. Live chat, media and template send — end-to-end verification (section E)

Prereqs: API reachable over public https; webhook registered for `message.received` + `message.status` with `WA_AGENT_WEBHOOK_SECRET` set; one consenting phone; **Admin**, **Salesperson A** (owns the test lead for that phone) and **Salesperson B** (does not). Run `pnpm --filter @vastu/api check:whatsapp` first. Run the API as a **single instance**.

New environment variable: `WHATSAPP_STREAM_ENABLED` (default `true`). `false` turns off live push; the web falls back to polling.

1. **Live receive.** Phone sends text, an image, a voice note, a PDF and a location -> A's open inbox shows each within about a second with no refresh; the unread badge rises; the pill says **Live**. B sees nothing.
2. **Media.** Image opens large; voice note plays; PDF downloads; a file WhatsApp no longer has shows "no longer available", not an error page.
3. **Live reply.** A replies -> exactly one message on the phone; ticks go sent -> delivered -> read live; double-click sends once.
4. **Cross-tab unread.** Open the chat in tab 1; tab 2's badge clears without a reload.
5. **Closed window.** For a chat whose last customer message is over 24 hours old the composer is replaced by "Send template"; the API refuses a text reply with `409`.
6. **Template into a chat.** Send an approved template (fill every field, try a name with `ç` in a URL-button field) -> arrives on the phone; the thread shows it labelled as a template; when the customer replies the composer unlocks.
7. **New chat with any number.** Admin: **New chat** -> any number (local Indian number and a `+` international number) -> template arrives; thread appears under Open. A not-on-WhatsApp number shows the message as failed with "This number is not on WhatsApp".
8. **Document-header template.** Pick a document-header template that has no stored file -> the link field is required (https only) -> the phone receives the PDF.
9. **Salesperson scope.** A can start a chat with their own lead's number; **New chat** to an unassigned or unknown number as A or B answers "No lead with that number is assigned to you". B cannot open A's thread, its media (`/api/whatsapp/messages/<id>/media` is `404`) or its stream events.
10. **Resolve / reopen.** Resolve a chat -> it leaves **Open** and appears under **Resolved**; the customer writes again -> it returns to **Open**.
11. **CRM links.** A's lead page shows **Open chat** (chat exists) or **Start chat**; both land on the right thread/dialog. HR or any role without WhatsApp sees neither.
12. **Resilience.** Stop the API about 30 seconds while the phone sends, restart -> the message appears once. Cut the browser's network -> pill shows **Reconnecting** and polling resumes; restore -> it converges. Confirm that the stream works through the Next.js `/api` proxy in your deployment (the pill turns **Live**); if a proxy buffers it, fix that or set `WHATSAPP_STREAM_ENABLED=false`.
13. **Switches.** `WHATSAPP_OUTBOUND_ENABLED=false` -> text and template sends return `503`, inbound is still stored. `WHATSAPP_STREAM_ENABLED=false` -> pill stays on Reconnecting and the inbox still updates by polling.
14. **Regression.** OTP login code and proposal share still deliver; no login code appears in `whatsapp_messages` or logs.
