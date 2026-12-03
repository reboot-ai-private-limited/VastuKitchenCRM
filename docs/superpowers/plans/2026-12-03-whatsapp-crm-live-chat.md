# WhatsApp Message UI + Live Chat Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Complete the WhatsApp **message** experience in the CRM web app and API: real-time (push) chat, customer media (images, voice notes, documents), conversation management, **template send from the inbox to any number**, inbound notifications, and "open chat" from a lead/customer.

> **Scope update (implementation):** template send from the inbox was put back in scope by the owner. Two items were **not built** and remain deferred: inbound-message notifications (needs a new notification type and mobile handling) and "create lead from an unknown number" (needs a leads-module contract change).

**Architecture:** Extend the existing hexagonal `apps/api/src/modules/whatsapp` module (port -> use cases -> Mongo adapter -> controller/route) and the web inbox in `apps/web/components/whatsapp`. Provider calls stay server-side behind `WhatsappMessengerPort` / `WaAgentClient`. Real-time uses Server-Sent Events fed by an in-process event bus; events carry ids only and every subscriber is access-filtered with the same `WhatsappAccess` rules as the REST routes.

**Tech Stack:** Express + Mongoose + Zod (`@vastu/contracts`), Vitest, Next.js + TanStack Query, WA AGENT REST API (`https://api.waagent.in/v1`).

**Spec:** WA AGENT docs (pasted in conversation, summarised in `docs/whatsapp-provider-contract.md`); original inbox plan `tasks/plan.md` (steps 1-6 shipped); runbook `docs/whatsapp-pilot-release.md`.

## Existing docs reviewed

| Doc | State | Action |
|---|---|---|
| `docs/whatsapp-provider-contract.md` | Accurate; says inbound media download is "deferred to post-v1" | Update in Task 8 (media now shipped) |
| `docs/whatsapp-pilot-release.md` | Accurate runbook for text inbox | Extend in Task 8 with section E |
| `tasks/plan.md`, `tasks/todo.md` | Original inbox plan; "Defer ... attachments", "Poll while the page is open" | Add follow-up checklist in Task 8 |
| `docs/adr/0004-whatsapp-wa-me.md` | **Stale**: still says wa.me only, "replace with Cloud API behind a `whatsapp` interface in the live phase" | New ADR-0013 supersedes it (Task 8) |
| `docs/03-architecture/overview.md` (line 31, 39) | **Stale**: lists WhatsApp = `wa.me` | Update (Task 8) |
| `docs/01-scope/mvp-scope.md` (line 23) | **Stale**: "WhatsApp Cloud API automation" listed as out of scope | Update (Task 8) |
| `docs/04-roadmap/risks.md` (line 5) | **Stale**: Cloud API blocked, use wa.me | Update (Task 8) |
| `docs/05-design/api-map.md`, `screens.md`, `design-system.md` | No inbox routes/screen/components | Add inbox section, screen and components (Task 8) |
| `docs/02-product/proposals.md` | Proposal send still returns `wa.me` link; OTP/proposal templates go through WA AGENT | No change; do not break (regression check) |
| `docs/02-product/assistant.md`, `03-architecture/assistant-and-rag.md` | Mention future "outbound WhatsApp sends" / "customer concierge" as high-risk, not built | No change; out of scope |
| `docs/mobile/*` (`projects-and-chat.md` etc.) | "chat" there is project feed chat, unrelated to WhatsApp | No change; mobile inbox out of scope |

## What already exists (do not rebuild)

Webhook (HMAC verify, challenge, dedupe, monotonic receipts), conversations/messages/read-state in Mongo, staff-scoped access (ADMIN all; SALES own leads; unmatched -> admin only), free-text reply with idempotency + uncertain reconciliation, 24h window check (composer disabled + 409 when closed), emergency switches (`WHATSAPP_OUTBOUND_ENABLED`, `WHATSAPP_PILOT_ADMIN_ONLY`), 4-5s polling UI, OTP + proposal templates via `WaAgentClient.sendTemplate` (backend only, unchanged).

## Global Constraints

- Free-text replies only inside 24h of the customer's last message. Outside it the composer stays disabled with the existing explanation; the CRM does **not** send templates from the inbox.
- WA AGENT has no free-form outbound media, so outbound attachments are not part of this plan; media is inbound-display only.
- Inbound `media.url` needs `Authorization: Bearer <WA_AGENT_API_KEY>`, follows redirects, and the key must **not** be forwarded to the redirect target. Statuses: 404 not on account, 410 gone, 413 >16 MB not stored yet (retry), 409 `META_ACCESS_REVOKED` (reconnect number; do not retry).
- `message.status` fires for every API send (OTP, proposals); unknown ids must stay tolerated and OTP contents never persisted or logged.
- `WA_AGENT_API_KEY` never reaches the browser. Reuse `requireSection('whatsapp','VIEW'|'EDIT')` and `WhatsappAccess`; add no new role logic.
- Webhook URL must be public `https` (443/8443), answer `2xx` <10s. Production API host: `api.rebootdemo.click`.

## Review Focus

- Customer message arrives while the browser's stream is disconnected: after reconnect (or fallback poll) it shows once, unread count correct.
- Salesperson B's stream never emits events for Salesperson A's conversation, even if B knows the id.
- Media 410/413/409 render a labelled "unavailable" state, never a broken image or 500; key never appears in a response/redirect/log.
- Customer writes to a RESOLVED conversation: it reopens and notifies, not silently stays hidden.
- Voice note / sticker / location / contact message types render a sensible label or player, not blank bubbles.
- Two browser tabs for the same user: reading in one clears unread in the other without a reload.

## File Structure

| File | Responsibility |
|---|---|
| `packages/contracts/src/whatsapp.ts` (modify) | Message DTO media fields, conversation `status`, list filters, stream event schema |
| `apps/api/src/shared/whatsapp/waAgentClient.ts` (modify) | `fetchMedia` |
| `apps/api/src/modules/whatsapp/domain/*` (modify) | Messenger port `fetchMedia`; conversation `status`; repo methods |
| `.../application/services/whatsappEvents.ts` (create) | In-process `WhatsappEventBus` |
| `.../application/usecases/whatsapp.media.usecase.ts` (create) | Authorised media fetch |
| `.../application/usecases/whatsapp.ops.usecases.ts` (create) | Resolve/reopen, create lead from unmatched chat, find by phone |
| `.../interface/whatsapp.stream.controller.ts` (create) | Stream ticket + SSE |
| `apps/web/lib/whatsapp-stream.ts` (create), `lib/api/whatsapp.ts` (modify) | SSE client with polling fallback; new hooks |
| `apps/web/components/whatsapp/media-attachment.tsx` (create); `whatsapp-view.tsx`, `message-bubble.tsx` (modify) | UI |
| `apps/web/components/leads/lead-detail.tsx`, `customers/customer-detail.tsx` (modify) | "Open chat" |
| docs listed above | Corrections |

---

### Task 1: Media download — provider client and API route

**Files:**
- Modify: `apps/api/src/shared/whatsapp/waAgentClient.ts`, `apps/api/src/modules/whatsapp/domain/whatsapp.repository.port.ts`, `.../infrastructure/waAgentInboxMessenger.adapter.ts`, `whatsapp.mapper.ts`, `whatsapp.controller.ts`, `whatsapp.route.ts`, `whatsapp.container.ts`, `packages/contracts/src/whatsapp.ts`
- Create: `application/usecases/whatsapp.media.usecase.ts`
- Test: `apps/api/src/shared/whatsapp/waAgent.test.ts`, `application/usecases/whatsapp.media.usecase.test.ts`, `interface/whatsapp.route.test.ts`

**Interfaces:**
- Produces: `WaAgentClient.fetchMedia(mediaId: string): Promise<{ stream: Readable; contentType: string; contentLength: number | null; filename: string | null }>` throwing `WaAgentError` with `waCode` in `MEDIA_NOT_FOUND | MEDIA_GONE | MEDIA_TOO_LARGE | META_ACCESS_REVOKED`; `WhatsappMessengerPort.fetchMedia(id)` (unconfigured adapter throws); `GetWhatsappMediaUseCase.execute(actor, { messageId }): Promise<{ stream; contentType; contentLength; filename }>`; route `GET /api/whatsapp/messages/:id/media` (VIEW); message DTO gains `mediaAvailable: boolean`, `mediaMimeType: string | null`, `mediaFilename: string | null`.
- Response headers: `Content-Disposition: inline` for image/audio/video/pdf else `attachment`; `Cache-Control: private, max-age=300`; `X-Content-Type-Options: nosniff`.

- [ ] **Step 1: Write failing tests.** Client: `fetchMedia follows 302 without forwarding Authorization to the redirect host`; `maps 404/410/413/409 to MEDIA_NOT_FOUND/MEDIA_GONE/MEDIA_TOO_LARGE/META_ACCESS_REVOKED`. Use case/route: `404 for a message in a conversation the actor cannot access`; `404 when the message has no media`; `410 -> JSON {code:'MEDIA_GONE'}`; `413 -> 413`; `META_ACCESS_REVOKED -> 503 and the log line has no API key`; `streams bytes with provider content type`.
- [ ] **Step 2: Run** `pnpm --filter @vastu/api exec vitest run src/shared/whatsapp/ src/modules/whatsapp/` — Expected: new tests FAIL.
- [ ] **Step 3: Implement** the signatures above. `fetchMedia` uses `redirect: 'manual'` and re-requests `Location` without `Authorization`. Controller pipes the stream and destroys it on client abort.
- [ ] **Step 4: Run** the same command plus `pnpm --filter @vastu/api exec tsc --noEmit` and the same for `@vastu/contracts` — Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat(whatsapp,api): authorised inbound media download`

---

### Task 2: Real-time push (SSE)

**Files:**
- Create: `application/services/whatsappEvents.ts`, `interface/whatsapp.stream.controller.ts`; tests `whatsappEvents.test.ts`, `interface/whatsapp.stream.route.test.ts`
- Modify: `application/usecases/whatsapp.usecases.ts` (publish after persist), `whatsapp.route.ts`, `whatsapp.container.ts`, `packages/contracts/src/whatsapp.ts`, `apps/api/src/config/env.ts` (`WHATSAPP_STREAM_ENABLED`, default `true`)

**Interfaces:**
- Produces: `WhatsappEventBus { publish(e: WhatsappStreamEvent): void; subscribe(fn: (e: WhatsappStreamEvent) => void): () => void }`; `WhatsappStreamEvent = { type: 'conversation.updated' | 'message.created' | 'message.status' | 'read.updated'; conversationId: string; messageId?: string; userId?: string }`. Events are ids only; clients refetch through the scoped REST routes, so the stream cannot leak content.
- Routes: `POST /api/whatsapp/stream-ticket` (VIEW) -> `{ ticket: string }` (single-use, 30s TTL, bound to user id, in-memory); `GET /api/whatsapp/stream?ticket=` -> `text/event-stream`, heartbeat comment every 25s, per-event `access.loadAuthorizedConversation` check (failure = skip), closes after 15 min so the client re-tickets. A ticket is used because `EventSource` cannot send an `Authorization` header and a JWT in a URL leaks into logs. `read.updated` carries `userId` and is delivered only to that user (cross-tab unread sync).
- Disabled (`WHATSAPP_STREAM_ENABLED=false`): both routes answer 503 and the web falls back to polling.

- [ ] **Step 1: Write failing tests:** `ticket is single use and expires after 30s`; `subscriber only receives events for conversations its user can access` (two users, one lead each); `inbound webhook publishes message.created + conversation.updated once, duplicate delivery publishes nothing`; `status receipt publishes message.status`; `mark read publishes read.updated to that user only`; `listener removed on client close`; `503 when disabled`.
- [ ] **Step 2: Run** `pnpm --filter @vastu/api exec vitest run src/modules/whatsapp/` — Expected: FAIL.
- [ ] **Step 3: Implement.** Publish after the Mongo write inside a `try/catch` so a bus error can never fail the webhook acknowledgement.
- [ ] **Step 4: Run** vitest + `tsc --noEmit` — Expected: PASS. Release note: the bus is per-process; run a single API instance (or add Redis pub/sub later). Confirm the production topology before release.
- [ ] **Step 5: Commit** `feat(whatsapp,api): scoped SSE stream with single-use tickets`

---

### Task 3: Conversation management (resolve, create lead, by-phone)

**Files:**
- Modify: contracts, `domain/conversation.entity.ts` (`status: 'OPEN' | 'RESOLVED'`, `resolvedAt`, `resolvedById`), `infrastructure/whatsapp.schemas.ts`, `mongoWhatsapp.adapter.ts`, port, route, controller, container; leads public contract only if it lacks creation (read `apps/api/src/modules/leads/leads.public.ts` first and call the existing create-lead use case, never write the leads collection directly)
- Create: `application/usecases/whatsapp.ops.usecases.ts`, test `whatsapp.ops.usecases.test.ts`

**Interfaces:**
- Produces: `ResolveWhatsappConversationUseCase.execute(actor, { conversationId, resolved: boolean })` (`POST /api/whatsapp/conversations/:id/resolve`, EDIT); inbound message on a RESOLVED thread sets it `OPEN` (in `updateConversationOnInbound`); list query gains `status?: 'OPEN'|'RESOLVED'|'ALL'` (default `OPEN`) and `unmatchedOnly?: boolean`; `CreateLeadFromConversationUseCase.execute(actor, { conversationId, name }): Promise<{ leadId: string }>` (`POST /api/whatsapp/conversations/:id/lead`; only `UNMATCHED` threads; actor needs EDIT on leads); `FindWhatsappConversationByPhoneUseCase.execute(actor, { phone }): Promise<ScopedWhatsappConversation | null>` (`GET /api/whatsapp/conversations/by-phone?phone=`; returns `null`, not 403, when the actor may not see it). Existing documents without `status` read as `OPEN`; no migration.

- [ ] **Step 1: Write failing tests:** `resolve then inbound reopens`; `list defaults to OPEN`; `unmatchedOnly filters`; `salesperson cannot create a lead from a thread they cannot see`; `creating a lead makes the thread MATCHED and visible to the assignee`; `by-phone returns null for a lead the salesperson does not own`.
- [ ] **Step 2: Run** vitest — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** vitest + `tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(whatsapp,api): conversation status, create lead from chat, lookup by phone`

---

### Task 4: Inbound-message notifications

**Files:**
- Modify: `whatsapp.usecases.ts` (webhook use case takes an optional notifier), `whatsapp.container.ts`; `apps/api/src/modules/notifications/notifications.public.ts` only if it lacks a "notify these users" method (read it first; reuse the existing in-app + FCM/APNs path)
- Test: `whatsapp.usecases.test.ts`

**Interfaces:**
- Produces: `WhatsappInboundNotifier.notifyInbound({ conversationId, customerLabel, preview, recipientUserIds }): Promise<void>`. Recipients: the matched lead's `assignedToId`; all ADMINs when unmatched/ambiguous. Throttle one notification per conversation per 60s. Preview for non-text uses the existing label (`[Image]`...). Notification deep-links to `/whatsapp?conversation=<id>`.

- [ ] **Step 1: Write failing tests:** `matched inbound notifies the assignee only`; `unmatched inbound notifies admins`; `duplicate delivery does not notify twice`; `second message within 60s is throttled`; `notifier failure does not fail the webhook`; `message on a resolved thread notifies and reopens`.
- [ ] **Step 2: Run** vitest — Expected: FAIL.
- [ ] **Step 3: Implement** (notifier errors caught and logged with `{ conversationId }` only).
- [ ] **Step 4: Run** vitest + `tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(whatsapp,api): notify on inbound WhatsApp messages`

---

### Task 5: Web — live message UI

**Files:**
- Create: `apps/web/lib/whatsapp-stream.ts`, `apps/web/components/whatsapp/media-attachment.tsx`, test `apps/web/lib/whatsapp-stream.test.ts`
- Modify: `apps/web/lib/api/whatsapp.ts`, `components/whatsapp/whatsapp-view.tsx`, `message-bubble.tsx`, `composer.tsx` (only the closed-window copy), `apps/web/lib/whatsapp-inbox.test.ts`

**Interfaces:**
- Consumes: Tasks 1-3 endpoints/contracts.
- Produces: `useWhatsappStream(): { connected: boolean }` — gets a ticket, opens `EventSource`, on `message.created|message.status|conversation.updated|read.updated` invalidates the conversation list and that conversation's messages; reconnects with exponential backoff (1s..30s) and re-tickets; `refetchInterval` becomes `connected ? false : existing`. Hooks: `useResolveWhatsappConversation()`, `useCreateLeadFromConversation()`.
- UI: `MediaAttachment` renders image (click to enlarge), audio player (voice notes), video, PDF/document download chip, with an "Unavailable" fallback on 410/413/503; location and contact messages show a labelled card; sticker renders as image; connection pill (Live / Reconnecting); list filter tabs Open / Resolved / Unmatched; Resolve/Reopen button; "Create lead" button on unmatched threads; closed-window composer keeps its disabled state with copy "The customer must message first; free-text replies are allowed for 24 hours after their last message". Failed/uncertain drafts preserved (existing behaviour must not regress).

- [ ] **Step 1: Write failing tests:** `stream invalidates the right queries per event type`; `polling continues while disconnected and stops while connected`; `reconnect re-requests a ticket`; `message bubble picks the player/label per message type`; `unavailable media shows fallback`; `filter tabs send the right status param`.
- [ ] **Step 2: Run** `pnpm --filter @vastu/web exec vitest run lib/whatsapp-stream.test.ts lib/whatsapp-inbox.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement**, following existing Tailwind/shadcn patterns in `whatsapp-view.tsx`.
- [ ] **Step 4: Run** the vitest command, `pnpm --filter @vastu/web exec tsc --noEmit`, `pnpm --filter @vastu/web lint` — Expected: PASS. Then visually check at desktop and phone widths with the `run` skill.
- [ ] **Step 5: Commit** `feat(web): live WhatsApp chat with media and conversation management`

---

### Task 6: CRM entry points (lead / customer -> chat)

**Files:**
- Modify: `apps/web/components/leads/lead-detail.tsx`, `customers/customer-detail.tsx`, `apps/web/app/(app)/whatsapp/page.tsx`, `whatsapp-view.tsx`, `apps/web/lib/whatsapp-inbox.test.ts`

**Interfaces:**
- Consumes: `GET /api/whatsapp/conversations/by-phone` (Task 3).
- Produces: web route `/whatsapp?phone=<e164>` and `/whatsapp?conversation=<id>` select the thread. Lead/customer detail show **"Open chat"** only when by-phone returns a thread; otherwise keep the existing `wa.me` button unchanged (a customer who never messaged cannot be replied to with free text). Notification deep link from Task 4 uses `?conversation=`.

- [ ] **Step 1: Write failing tests:** `?phone= selects the matching conversation`; `?conversation= selects by id`; `lead detail shows Open chat only when a thread exists`.
- [ ] **Step 2: Run** the web vitest command — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** web vitest + `tsc --noEmit` — Expected: PASS.
- [ ] **Step 5: Commit** `feat(web): open WhatsApp chat from lead and customer`

---

### Task 7: Config and check script

**Files:**
- Modify: `apps/api/src/scripts/check-whatsapp.ts`, `apps/api/.env.example`

- [ ] **Step 1:** Add to `check:whatsapp` an assertion that OpenAPI exposes `GET /v1/media/{id}`; document `WHATSAPP_STREAM_ENABLED` plus the existing `WA_AGENT_WEBHOOK_SECRET`, `WHATSAPP_OUTBOUND_ENABLED`, `WHATSAPP_PILOT_ADMIN_ONLY` in `.env.example`.
- [ ] **Step 2: Run** `pnpm --filter @vastu/api check:whatsapp` — Expected: exit 0 (needs real credentials in `apps/api/.env`).
- [ ] **Step 3: Commit** `chore(whatsapp,api): check script covers media; document stream flag`

---

### Task 8: Documentation corrections and E2E runbook

**Files:**
- Create: `docs/adr/0013-whatsapp-wa-agent-inbox.md` (decision: WA AGENT behind the `whatsapp` module; SSE; supersedes 0004 for inbox, `wa.me` remains for proposal sharing from the app)
- Modify: `docs/adr/0004-whatsapp-wa-me.md` (Status: "Superseded in part by ADR-0013"), `docs/03-architecture/overview.md` (lines 31, 39), `docs/01-scope/mvp-scope.md` (line 23), `docs/04-roadmap/risks.md` (line 5), `docs/05-design/api-map.md` (WhatsApp inbox section: all `/api/whatsapp/*` routes with permissions), `docs/05-design/screens.md` (inbox screen), `docs/05-design/design-system.md` (new components `MediaAttachment`, connection pill), `docs/whatsapp-provider-contract.md` (media now supported), `docs/whatsapp-pilot-release.md` (section E), `tasks/todo.md`

- [ ] **Step 1:** Make the edits above; `docs/whatsapp-pilot-release.md` section E contains the checklist below.
- [ ] **Step 2: Run** full suites: `pnpm --filter @vastu/api exec vitest run`, `pnpm --filter @vastu/web exec vitest run`, both `tsc --noEmit` — Expected: all PASS.
- [ ] **Step 3: Commit** `docs(whatsapp): supersede wa.me ADR, document inbox routes, E2E runbook`

---

## End-to-end verification checklist (for you)

Prereqs: API reachable over public https; webhook registered in the WA AGENT portal for `message.received` + `message.status`, secret in `WA_AGENT_WEBHOOK_SECRET`; one consenting phone; Admin + Salesperson A (owns the test lead) + Salesperson B (does not).

1. **Live receive:** phone sends text, image, voice note, PDF, location -> appears in A's open inbox within ~1s with no refresh; unread badge increments; A is notified; B sees nothing. Pill shows "Live".
2. **Media:** image enlarges, voice note plays, PDF downloads; an expired file shows "Unavailable", not an error page.
3. **Live reply:** A replies -> one message on the phone; ticks go sent -> delivered -> read live; double-click sends once.
4. **Cross-tab unread:** open the thread in tab 1; tab 2's badge clears without reload.
5. **Closed window:** a thread >24h old shows the disabled composer with the explanation; API returns 409.
6. **Resolve/reopen:** Resolve a thread -> leaves Open list; customer messages again -> reopens and notifies.
7. **Unknown number:** only Admin sees it (Unmatched); "Create lead" makes it visible to the assigned salesperson.
8. **CRM entry:** lead detail shows "Open chat" when a thread exists and lands on it; B cannot open it by URL.
9. **Resilience:** stop the API ~30s while the phone sends -> restart -> message appears once; cut browser network -> "Reconnecting" + polling resumes; restore -> converges.
10. **Switches:** `WHATSAPP_OUTBOUND_ENABLED=false` -> send 503, inbound still stored; `WHATSAPP_STREAM_ENABLED=false` -> UI polls.
11. **Regression:** OTP login code and proposal share still work; no OTP code in `whatsapp_messages` or logs.

## Self-review notes

- Coverage: live push (T2,T5), media (T1,T5), conversation management (T3,T5), notifications (T4), CRM entry (T6), config (T7), docs + E2E (T8). Template sending/picking is removed entirely; the backend OTP/proposal template path is untouched.
- Deferred: mobile inbox, outbound attachments (provider does not support free-form), quick replies, internal notes, bots, campaigns, multi-instance fan-out (Redis), historical import.
