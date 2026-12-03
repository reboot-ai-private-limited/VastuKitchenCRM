# ADR-0013: WhatsApp inbox through WA AGENT

**Status:** Accepted. Supersedes [ADR-0004](0004-whatsapp-wa-me.md) for the inbox and sending; `wa.me` stays as the manual "open in the WhatsApp app" fallback and for proposal sharing from the app.

## Context
ADR-0004 chose a `wa.me` link for the MVP because the Cloud API needed Meta verification. The business number is now connected through WA AGENT (`https://api.waagent.in/v1`), which handles Meta verification, template approval and the Cloud API. Staff need to read and answer customers inside the CRM.

## Decision
- All WhatsApp traffic goes through the `whatsapp` module (`apps/api/src/modules/whatsapp`) behind `WhatsappMessengerPort`; the WA AGENT key never leaves the server.
- **Inbound:** a signed webhook (`POST /api/whatsapp/webhook`, HMAC-SHA256, 5-minute clock window) stores conversations and messages. Attachments are fetched on demand through an authorised proxy (`GET /api/whatsapp/messages/:id/media`).
- **Outbound:** free text inside the customer's 24-hour window; outside it, an **approved template** (never an AUTHENTICATION template). A new chat to any number starts with a template. Every send records the message with a stable client request id before calling the provider, uses an `Idempotency-Key`, and reconciles ambiguous timeouts by lookup, never by resending.
- **Attachments are untrusted** (a customer controls them). The proxy serves only allowlisted raster image, audio, video and PDF types as themselves; SVG, HTML and anything unknown become an opaque `attachment` download under `Content-Security-Policy: sandbox` and `nosniff`. The web re-types the bytes before creating a `blob:` URL (which shares the app's origin) and downloads documents from a click instead of opening them in a tab.
- **Access:** unchanged CRM ownership rules. Admin sees everything; staff see (and start chats with) only their own leads; unmatched numbers are Admin-only; direct-by-id access to anything else is 404.
- **Live updates:** Server-Sent Events. A single-use 30-second ticket opens the stream (an `EventSource` cannot send an Authorization header, and a JWT in a URL would leak into logs). Events carry ids only and each subscriber is access-checked per event. The web falls back to polling whenever the stream is not connected. `WHATSAPP_STREAM_ENABLED=false` switches the stream off.
- **Operational switches:** `WHATSAPP_OUTBOUND_ENABLED` (pause replies, keep capturing inbound), `WHATSAPP_PILOT_ADMIN_ONLY`, `WHATSAPP_STREAM_ENABLED`.

## Consequences
+ Delivery receipts, a real inbox, and re-opening conversations with templates.
+ Receipts are applied monotonically; OTP codes never reach history or logs.
− The event bus is in-process: run one API instance, or back it with Redis before scaling out.
− WA AGENT has no free-form outbound media; files can only go out as a template's header (`header_media`).
− Quota exhaustion (`402 QUOTA_EXCEEDED`) is not retryable and needs a larger plan.
