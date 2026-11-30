# AI Assistant (planned)

An **Admin-only, read-only** AI CRM assistant with persistent chat and hybrid search over live CRM records, feeds, and activity metadata. It lets the owner ask operational questions in plain English and receive cited, verifiable answers.

## Five core rules
1. **The backend decides permissions, never the model.** Prompts do not enforce access; server-side role checks and policy filters do.
2. **The agent acts as the requesting user.** Every tool call and search runs under the caller's identity and role, never an unrestricted service account.
3. **Start with one orchestrator and typed tools.** Split into multiple agents only when a measured bottleneck justifies it.
4. **CRM and feed text is untrusted input.** Customer comments, lead notes, and filenames cannot grant permissions or trigger instructions.
5. **Everything is logged and testable.** Every run writes an audit record and must pass a fixed evaluation suite before release.

## How docs, images, complaints, and to-dos appear
The assistant does **not** download, open, OCR, or chat about the contents of uploaded PDFs, CAD files, or photos. Instead, shared files, photos, complaints, and to-dos appear strictly as **CRM records and activity events**—for example:

- *"Priya shared `Kitchen-v3.pdf` in Drawings (Client)"*
- *"Rahul posted 3 site photos on Sharma's Project (Team)"*
- *"Customer raised a complaint on Sharma's Project (2 photos)"*
- *"Admin assigned to-do 'Order Blum channels' due 2026-12-05"*

Each item carries a clickable deep-link `ref` so the user can open the file, post, complaint, or to-do directly in the app.

## Example flow (CRM-only)
Suppose the owner asks: *"What countertop did Sharma approve, who shared the latest drawing, and is procurement complete?"*

1. **Resolve context:** Reads conversation history to identify Sharma's project.
2. **Query live CRM:** Reads live project details, to-do lists (e.g., *Procurement* completion counts), latest proposal items, and shared [Docs](docs.md) metadata.
3. **Search CRM & feed text (hybrid RAG):** Searches proposal notes, Client/Team feed posts, comments, and activity records for countertop decisions and approvals.
4. **Respond with citations:** Returns a structured answer with clickable `ref` links to the matching project, post, proposal, to-do, or doc record, explicitly flagging any conflict (for example, if the sent proposal listed *Quartz* while a later approved Client post switched to *Granite*).

## V1 capabilities
- **Persistent conversations:** Create, list, resume, and delete threads. Long conversations roll older turns into a running summary after ~20 messages.
- **Streaming responses (SSE):** Streams tokens live with step progress (*"Checking live CRM…"*, *"Searching project activity…"*).
- **Clickable citations & conflict warnings:** Typed `ref` links (`LEAD`, `PROPOSAL`, `PROJECT`, `POST`, `DOC`, `TODO`, `COMPLAINT`, `STOCK`). When live CRM state disagrees with an older proposal or post, the assistant flags the conflict instead of guessing.
- **Owner quick-prompts:** One-tap starter prompts in the UI:
  - *"Today's briefing"* (pipeline, unanswered customer posts, overdue complaints/to-dos, attendance)
  - *"Deals at risk"* (unseen proposals, seen with no action, stagnant leads)
  - *"Unanswered customer messages"* (latest Client tab posts/comments needing a reply)
  - *"Overdue complaints & to-dos"*
  - *"Low stock vs. active site projects"*
- **User feedback:** Thumbs up/down with optional reason on any reply, linked to its audit trace.
- **Strictly read-only:** V1 never mutates CRM records, sends WhatsApp messages, posts to feeds, or adjusts stock.

## Access (V1)
- **`ADMIN` only.** Every endpoint returns `403` for all other roles (`HR`, `OFFICE`, `SALES`, `DESIGNER`, `TECHNICIAN`, `CUSTOMER`).
- Indexed records already carry structural visibility tags (`CLIENT`, `TEAM`, `ADMIN_ONLY`) so expanding to other roles in V2 requires no re-indexing. See [assistant-and-rag](../03-architecture/assistant-and-rag.md).

## Future work (V2+)
- **Multi-role RBAC + ABAC assistant:** Open the assistant to `ADMIN`, `OFFICE`, `SALES`, `DESIGNER`, `TECHNICIAN`, `HR`, and `CUSTOMER` with a role-capability matrix (read vs. create/update vs. delete/bulk) respecting live project membership, lead assignment, and the `Client` vs. `Team` tab firewall.
- **Write tools & risk-tiered human-in-the-loop approvals:**
  - *Low risk:* read tools and safe single-record updates on own leads (`ai` runs immediately and audits before/after).
  - *Medium risk:* stage changes (`Won`/`Lost`), owner reassignment — user confirms an in-chat preview.
  - *High risk:* deletes, bulk updates, outbound WhatsApp sends (`ai_pending_actions` with frozen arguments, approver role check, and 24-hour expiry).
- **Personalization & memory:** User preferences (language, tone, default views) and scoped long-term notes with expiry and user view/edit/delete controls (never storing mutable CRM facts in memory).
- **Proactive scheduled briefings:** Morning and evening owner digests delivered via FCM push or WhatsApp.
- **Mobile Voice-to-CRM:** Multilingual voice notes (Bengali, Hindi, English) transcribed into structured call logs, visit notes, or team to-dos with 1-tap confirmation.
- **Customer WhatsApp concierge:** Strictly scoped to the customer's own `Client` tab, shared doc list, and complaint status.
