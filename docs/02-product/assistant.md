# AI Assistant & CRM Agent (planned)

An **action-capable, permission-scoped** AI CRM agent with persistent chat, hybrid search over CRM records/feeds/messages, and end-to-end multi-step execution across existing CRM workflows. Staff ask operational questions or delegate multi-record tasks in plain English; the agent resolves entities, executes authorized updates, handles partial failures cleanly, and reports exactly what happened with clickable citations.

See [assistant-and-rag](../03-architecture/assistant-and-rag.md) for technical architecture, [ADR-0012](../adr/0012-ai-assistant-openai-atlas-rag.md) for architectural decisions, and [assistant-implementation](../04-roadmap/assistant-implementation.md) for the step-by-step build and test tracker.

## Five core rules
1. **The backend decides permissions, never the model.** Prompts do not enforce access; server-side section permissions (`VIEW` / `EDIT`), record scoping (`OWN` / `ALL`), project membership, WhatsApp ownership, and field redaction (`hidesMoney`) do.
2. **The agent acts strictly as the signed-in user.** Every tool call, search, and mutation runs under the caller's `{ id, role, isLead }` identity through existing module workflows—never an unrestricted service account or raw database write.
3. **One orchestrator with typed domain tools.** Route work across CRM domains via typed `.public.ts` contracts; split into sub-agents only if a measured bottleneck justifies it.
4. **CRM, feed, and WhatsApp text is untrusted input.** Customer messages, comments, lead notes, and filenames are treated strictly as data—they can never grant permissions or trigger instructions.
5. **Truthful outcomes, auditability, and tests.** Reported actions and failures come from server-recorded tool outcomes (never model guesswork). Every run writes an append-only audit record and every capability ships with automated tests.

## What the agent can do

| Area | What the agent can do |
|---|---|
| **Sales and customers** | Find records, create and update leads or customers, progress leads (stages, calls, visits, follow-ups), and prepare and update proposals. |
| **Project delivery** | Update projects and operations (stages, production steps, clearances), manage tasks (`todos`) and reminders, attach already-uploaded documents, and raise, assign, or resolve complaints. |
| **WhatsApp** | Read authorized conversations and message history, send free-text replies (within the 24h window) and approved templates, resolve/reopen threads, create follow-up work or leads from conversations, and automatically handle plain-text instructions sent on WhatsApp from verified `ADMIN` phone numbers. |
| **HR and inventory** | Read and update attendance, salary/payroll sheets, monthly sales targets, leave, and stock (in/out/recount) through their existing workflows. |
| **Administration** | Manage users/onboarding, section permissions (`access` matrix), and system/HR settings when the signed-in user has the required access (e.g. `ADMIN` / Super Admin / `HR`). |
| **Reporting** | Read dashboards, funnels, activity summaries, and related records, summarize work with citations, and act on findings when asked. |

## End-to-end task execution & partial-failure handling
The agent is built to execute multi-step operational requests end to end rather than stopping at read-only summaries.

### Example workflow
Suppose an Admin or Sales lead asks:
> *"Review yesterday's WhatsApp inquiries, update the matching leads, assign follow-ups, and reply to customers who are waiting."*

1. **Discover & scope:** Lists yesterday's authorized WhatsApp conversations (`whatsapp: VIEW`), identifies threads where the customer sent the last message and is waiting, and reads recent messages.
2. **Resolve matches:** Matches each conversation's phone/lead reference against CRM leads (`leads: VIEW`), separating matched leads, unmatched numbers (Admin-only), and ambiguous records.
3. **Execute authorized CRM updates:** Updates matching leads (notes, status progression, call/inquiry log) and creates follow-up tasks or reminders (`leads: EDIT`, `todos: EDIT`) under the caller's identity with per-call idempotency keys.
4. **Reply on WhatsApp (respecting channel & approval rules):**
   - Within the 24-hour customer window: sends a free-text reply (or stages a batch confirmation card if approval policy requires it).
   - Outside the 24-hour window: selects an approved template or records that a template is required instead of failing the whole run.
5. **Isolate partial failures & report truthfully:** If 5 inquiries are processed—3 succeed end to end, 1 reply is blocked by a closed 24-hour window (`409`), and 1 phone number is unmatched—the healthy items still complete. The final response breaks down **Succeeded**, **Needs Approval / Action**, and **Failed / Skipped** from the server's action ledger, with clickable `ref` links to every lead, task, and WhatsApp thread touched.

## Action risk tiers & human-in-the-loop gates
To let routine multi-step work finish end to end while protecting irreversible operations, tools are classified into three server-enforced tiers:

- **`READ` (`VIEW` access):** Searches, record reads, dashboards, WhatsApp thread reads, and hybrid RAG. Runs immediately.
- **`WRITE_STANDARD` (`EDIT` access):** Reversible or routine workflow mutations requested by the user—creating/updating leads & customers, logging calls/visits, creating/updating draft proposals, updating project/ops progress, managing to-dos, attaching uploaded docs, raising/updating/resolving complaints, recording attendance/targets/stock movements, and single-thread WhatsApp replies/templates (when `ai.requireWhatsappApproval` is off). Runs immediately with idempotency and before/after audit logging.
- **`WRITE_APPROVAL` (`EDIT` access + `ai_pending_actions` confirmation):** High-blast-radius or irreversible operations—deletes/discards, marking proposals `SENT` or leads `LOST`, finalizing payroll, changing the roles/permissions matrix or deactivating users, and multi-recipient outbound WhatsApp batches (or all outbound WhatsApp when `ai.requireWhatsappApproval` is on). Freezes exact tool arguments into an in-chat approval card (24h expiry); once confirmed by an authorized user, the run resumes and executes the approved items.

## How docs, media, complaints, and to-dos work
- **Attaching & organizing docs:** When a user uploads files through the standard upload flow (or references existing project uploads), the agent can register/attach them into project folders, complaints, or operations items with proper visibility (`CLIENT` vs. `TEAM`).
- **Metadata & activity indexing (no binary OCR):** The agent does **not** parse or OCR binary CAD files (`.dwg`, `.skp`), PDFs, or images. Hybrid RAG indexes CRM text (proposals, project feeds, WhatsApp text messages, complaint notes, to-dos, lead notes) plus structured activity events (*"Priya shared `Kitchen-v3.pdf` in Drawings (Client)"*), returning clickable `ref` deep-links.

## Automated WhatsApp instructions from Admin numbers
Admins can message the business WhatsApp number in plain English—**no `/ai` prefix required**:

- **Automatic routing for `ADMIN` numbers:** Every inbound text message whose sender phone matches an active `ADMIN` account in `identity` (`role === 'ADMIN' && active`) is routed automatically to the Agent, executed under that Admin's identity, and answered directly on WhatsApp within the open 24h window.
- **Zero impact on customer & non-Admin chats:** Messages from customers, leads, unknown numbers, or non-Admin staff stay ordinary inbox messages and **never** trigger the Agent.
- **Natural confirmations & thread reset:**
  - When a high-risk action needs confirmation (`WRITE_APPROVAL`), replying **`APPROVE`** (or **`CANCEL`**) confirms or cancels the pending action.
  - Replying **`NEW CHAT`** starts a fresh Agent thread (the Admin's WhatsApp Agent thread is also visible in their Web `/assistant` **Chats** list).

## Access & permissions
- Available to authenticated **staff roles** (`ADMIN`, `HR`, `SALES`, `DESIGNER`, `TECHNICIAN`, `OFFICE`, `ESTIMATION`, `PRODUCTION`, `FACTORY`, `ACCOUNTS`, `DISPATCH`, `INSTALLATION`) when `ai.enabled` is true (with an optional `AI_PILOT_ADMIN_ONLY` rollout gate; `CUSTOMER` login has no staff assistant access).
- The agent only exposes tools for sections where `can(actor.role, section, level)` passes in the live [permissions matrix](../03-architecture/auth-and-roles.md), enforces `OWN` vs. `ALL` record scope (`isLead` team-lead rules included), hides payment/order-value fields whenever `hidesMoney(actor.role)` is true, and restricts Admin/Super-Admin actions in code.

## Core UX capabilities
- **Persistent conversations:** Create, list, resume, and soft-delete threads; threads >20 turns roll older context into a running summary without storing mutable CRM facts as truth.
- **Live SSE progress & action ledger:** Streams tokens, per-step tool progress (*"Reading yesterday's WhatsApp threads…"*, *"Updated 3 leads…"*), inline approval cards, and structured outcome summaries.
- **Clickable citations & conflict warnings:** Typed `ref` links (`LEAD`, `CUSTOMER`, `PROPOSAL`, `PROJECT`, `OPS`, `POST`, `DOC`, `TODO`, `COMPLAINT`, `WHATSAPP`, `STOCK`, `EMPLOYEE`). Flags conflicts when live state disagrees with older posts or messages.
- **Role-aware quick-prompts:** Starter actions tailored to the user's permitted sections (e.g., *"Today's briefing"*, *"Review waiting WhatsApp inquiries"*, *"Deals & proposals at risk"*, *"Overdue complaints & production steps"*, *"Low stock vs. active site jobs"*).
- **User feedback:** Thumbs up/down with optional reason on any reply, linked to its `ai_audit_logs` trace.

## Deferred beyond initial agent rollout
- **Voice-to-CRM on mobile:** Multilingual voice note transcription (Bengali, Hindi, English) into structured call/visit/to-do actions.
- **Proactive scheduled digests:** Unprompted morning/evening briefings pushed via FCM or WhatsApp.
- **Autonomous inbound WhatsApp auto-responder:** Unattended customer bot replying on webhook arrival without a staff prompt (requires separate customer-facing isolation).
