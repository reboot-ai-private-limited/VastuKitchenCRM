# AI CRM Agent — Implementation Order & Progress Tracker

Step-by-step build and test tracker for the action-capable AI CRM Agent ([product spec](../02-product/assistant.md) · [architecture](../03-architecture/assistant-and-rag.md) · [ADR-0012](../adr/0012-ai-assistant-openai-atlas-rag.md)).

## Execution Rule: One Slice at a Time with Tests
Every slice below is a self-contained vertical increment (2–5 core files) designed to be built, verified, and committed **one at a time**:

1. **Pick the first `[ ]` slice** in the Progress Summary table whose dependencies are `[x]`. Do **not** combine multiple slices into one step.
2. **Write failing tests first (TDD):** use in-memory fakes (`LlmPort`, `EmbeddingPort`, repos, `.public.ts` stubs) for use-case tests and Express `supertest` for route/permission gates.
3. **Implement the slice** strictly through `.public.ts` contracts—never import another module's schemas or internals from `assistant/`.
4. **Run all verification commands** for that slice (`vitest`, `tsc --noEmit`, and `depcruise`).
5. **Update this file:** check off `[x]` criteria in the slice section and update its row in the **Progress Summary** table (`DONE`, date, commit/notes) before starting the next slice.

---

## Progress Summary

| # | Slice | Phase / Area | Status | Focused Test Command | Completed (Date / Commit) |
|---|---|---|---|---|---|
| **01** | Contracts, Settings Keys & Tier-8 Scaffold | Phase 1: Foundation | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/` | 2026-12-04 (6/6 assistant tests + settings + depcruise green) |
| **02** | Conversations, Bounded Orchestrator & SSE Loop | Phase 1: Foundation | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/orchestrator.test.ts` | 2026-12-04 (10/10 assistant tests + SSE + depcruise green) |
| **03** | Section Permissions, Partial-Failure Ledger & Approvals | Phase 1: Foundation | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/approvals.test.ts` | 2026-12-04 (14/14 assistant tests + approvals HTTP + depcruise green) |
| **04** | Web Assistant UI, Streaming Progress & Approval Cards | Phase 1: Foundation | `[x]` | `pnpm --filter @vastu/web exec vitest run lib/assistant-stream.test.ts` | 2026-12-04 (205/205 web tests + tsc clean) |
| **05** | Hybrid RAG Indexer, Event Subscribers & Search Tool | Phase 2: RAG & Reporting | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/rag/rag.test.ts` | 2026-12-04 (RRF + ACL + contentHash + depcruise green) |
| **06** | Reporting & Dashboard Tools | Phase 2: RAG & Reporting | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/tools/reporting.tools.test.ts` | 2026-12-04 (dashboard:VIEW + hidesMoney verified) |
| **07** | Sales & Customers — Leads & Customers Tools | Phase 3: Domain Tools | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/tools/leads-customers.tools.test.ts` | 2026-12-04 (OWN/isLead scope + LOST approval green) |
| **08** | Sales & Customers — Proposals Tools | Phase 3: Domain Tools | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/tools/proposals.tools.test.ts` | 2026-12-04 (drafts + send approval + hidesMoney green) |
| **09** | WhatsApp Inbox Read, Reply, Template & Triage Tools | Phase 3: Domain Tools | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/tools/whatsapp.tools.test.ts` | 2026-12-04 (Flagship E2E triage + 409 isolation green) |
| **10** | Automated Admin WhatsApp Prompt Channel | Phase 3: Domain Tools | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/whatsappCommand.test.ts` | 2026-12-04 (plain-text Admin channel + APPROVE/CANCEL/NEW CHAT green) |
| **11** | Project Delivery — Projects, Feed & Operations Tools | Phase 3: Domain Tools | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/tools/projects-ops.tools.test.ts` | 2026-12-04 (projects + feed + ops + payments:EDIT + close approval green) |
| **12** | Project Delivery — To-dos, Reminders & Docs Tools | Phase 3: Domain Tools | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/tools/todos-docs.tools.test.ts` | 2026-12-04 (todos + docs + reminders_run + delete/CLIENT approvals green) |
| **13** | Project Delivery — Complaints Tools | Phase 3: Domain Tools | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/tools/complaints.tools.test.ts` | 2026-12-04 (complaints + 409 conflict isolation + close approval green) |
| **14** | HR & Inventory — Attendance, Leave, Salary & Stocks | Phase 3: Domain Tools | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/tools/hr-stocks.tools.test.ts` | 2026-12-04 (HR/stocks scopes + payroll/policy/recount approvals green) |
| **15** | Administration — Users, Permissions Matrix & Settings | Phase 3: Domain Tools | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/application/tools/admin.tools.test.ts` | 2026-12-04 (HR/Super-Admin + matrix/settings approvals + Checkpoint 3 green) |
| **16** | Multi-Role Security, Red-Team & E2E Workflow Eval Suite | Phase 4: Hardening | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/eval/` | 2026-12-04 (12 roles + hidesMoney + red-team + idempotency green) |
| **17** | Role Quick-Prompts, Token Budgets & Pilot Runbook | Phase 4: Hardening | `[x]` | `pnpm --filter @vastu/api exec vitest run src/modules/assistant/ && pnpm --filter @vastu/web exec vitest run` | 2026-12-04 (budget guard + observability + pilot runbook + full monorepo green) |

### Standing Architecture & Typecheck Commands (run on every slice)
```bash
pnpm --filter @vastu/contracts exec tsc --noEmit
pnpm --filter @vastu/api exec tsc --noEmit
pnpm --filter @vastu/api exec depcruise src --config .dependency-cruiser.cjs
```

---

## Phase 1: Core Agent Foundation, Guardrails & Web Shell

### Slice 01: Contracts, Settings Keys & Tier-8 Module Scaffold
- **Dependencies:** None
- **Scope (M):** Add shared Zod contracts (`AssistantResponseSchema`, citations, action ledger items, pending approvals, SSE events), add `ai.enabled` and `ai.requireWhatsappApproval` to `settings`, register `['assistant']` as Tier 8 in `.dependency-cruiser.cjs`, define `LlmPort` / `EmbeddingPort` with OpenAI + disabled no-op adapters, and mount `GET /api/assistant/status`.
- **Files:**
  - `packages/contracts/src/assistant.ts` (create), `packages/contracts/src/settings.ts` (modify), `packages/contracts/src/index.ts` (modify)
  - `apps/api/.dependency-cruiser.cjs` (modify — add Tier 8 `['assistant']`), `apps/api/src/config/env.ts` (modify — OpenAI & `AI_PILOT_ADMIN_ONLY` vars)
  - `apps/api/src/modules/assistant/` (`assistant.public.ts`, `assistant.container.ts`, `domain/llm.port.ts`, `infrastructure/openaiLlm.adapter.ts`, `interface/assistant.route.ts`)
  - `apps/api/src/container.ts`, `apps/api/src/routes.ts` (wire `assistant`)
- **Acceptance & Test Criteria:**
  - [x] `GET /api/assistant/status` returns `401` unauthenticated, `403` for `CUSTOMER` (or non-Admin when `AI_PILOT_ADMIN_ONLY=true`), and `{ enabled, configured, quickPrompts }` for staff.
  - [x] No-op adapter starts cleanly when `OPENAI_API_KEY` is unset and reports `configured: false`.
  - [x] `depcruise` passes with `assistant` on Tier 8.

### Slice 02: Conversations, Bounded Orchestrator & SSE Loop
- **Dependencies:** Slice 01
- **Scope (M):** Persist `ai_conversations`, `ai_messages`, `ai_runs`, and append-only `ai_audit_logs`; build the bounded multi-step orchestrator (`MAX_STEPS = 25`, `MAX_PARALLEL_TOOLS = 5`, rolling summary after 20 turns, 2x Zod envelope retry); expose conversation CRUD, SSE message streaming, and message feedback.
- **Files:**
  - `apps/api/src/modules/assistant/domain/` (`assistant.entities.ts`, `assistant.repository.port.ts`)
  - `apps/api/src/modules/assistant/infrastructure/` (`assistant.schemas.ts`, `mongoAssistant.adapter.ts`)
  - `apps/api/src/modules/assistant/application/` (`orchestrator.usecase.ts`, `conversations.usecases.ts`, `testing/fakes.ts`)
  - `apps/api/src/modules/assistant/interface/` (`assistant.controller.ts`, `assistant.sse.controller.ts`)
- **Acceptance & Test Criteria:**
  - [x] User A cannot list, read, message, or delete User B's conversation (`404`).
  - [x] Orchestrator executes multi-turn parallel tool calls up to `MAX_STEPS = 25`, retries malformed JSON up to 2 times, summarizes >20 message history, and writes an append-only `ai_audit_logs` entry.
  - [x] `POST /api/assistant/conversations/:id/messages` emits ordered SSE events (`status`, `tool_call`, `tool_result`, `delta`, `done`) and `POST /api/assistant/messages/:id/feedback` records thumbs up/down.

### Slice 03: Section Permissions, Partial-Failure Ledger & Approvals
- **Dependencies:** Slice 02
- **Scope (M):** Build `ToolRegistry` wired to `can(actor.role, section, level)` and `hidesMoney(actor.role)`; wrap tool execution in a non-throwing boundary that records deterministic `idempotencyKey = "${runId}:${step}:${callIdx}"` and per-call outcomes in `ai_runs.actions[]`; add `ai_pending_actions` (24h expiry) plus confirm/reject endpoints.
- **Files:**
  - `apps/api/src/modules/assistant/domain/tool.types.ts` (create)
  - `apps/api/src/modules/assistant/application/services/toolRegistry.ts` (create)
  - `apps/api/src/modules/assistant/application/approvals.usecases.ts` (create)
  - `apps/api/src/modules/assistant/infrastructure/assistant.schemas.ts`, `mongoAssistant.adapter.ts`, `interface/assistant.route.ts` (modify)
- **Acceptance & Test Criteria:**
  - [x] Tools requiring `EDIT` on a section are omitted from tool schemas and rejected at execution time (`403`/`not found`) when the caller only has `VIEW` or `NONE`.
  - [x] In a 3-item batch where item 2 throws `AppError.conflict` (`409`), items 1 and 3 succeed, run status is `PARTIAL`, and `actionsTaken[]` / `partialFailures[]` match `ai_runs.actions[]` verbatim.
  - [x] `WRITE_APPROVAL` tools freeze arguments in `ai_pending_actions`; `POST /api/assistant/approvals/:id/confirm` re-verifies live caller permissions, rejects expired (>24h) or tampered actions, executes once idempotently, and logs audit state.

### Slice 04: Web Assistant UI, Streaming Progress & Approval Cards
- **Dependencies:** Slice 03
- **Scope (M):** Add `/assistant` page and sidebar navigation in `apps/web`, thread list, SSE streaming hook, live tool-step indicator, clickable `ref` citation badges, structured outcome summary (`Succeeded` / `Failed` / `Needs Approval`), and inline Confirm/Reject approval cards.
- **Files:**
  - `apps/web/lib/api/assistant.ts`, `apps/web/lib/assistant-stream.ts`, `apps/web/lib/assistant-stream.test.ts` (create)
  - `apps/web/app/(app)/assistant/page.tsx` (create)
  - `apps/web/components/assistant/` (`assistant-view.tsx`, `message-card.tsx`, `approval-card.tsx`, `citation-chip.tsx`)
  - `apps/web/components/layout/` (add Assistant nav entry when `status.enabled` is true)
- **Acceptance & Test Criteria:**
  - [x] Streaming states, citations, partial-failure badges, and approval Confirm/Reject transitions pass unit tests in `lib/assistant-stream.test.ts`.
  - [x] `pnpm --filter @vastu/web exec tsc --noEmit` passes cleanly.

### Checkpoint 1 (After Slices 01–04)
- [x] All Phase 1 API & Web Vitest suites pass; `depcruise` and `tsc --noEmit` pass across `contracts`, `api`, and `web`.

---

## Phase 2: Hybrid RAG & Reporting Foundation

### Slice 05: Hybrid RAG Indexer, Event Subscribers & Search Tool
- **Dependencies:** Slice 03
- **Scope (M):** Create `ai_knowledge_chunks` schema, contextual chunker with SHA-256 `contentHash` deduplication, parallel Atlas `$vectorSearch` + `$search` merged via TypeScript RRF (`k = 60`), structural ACL + `hidesMoney` pre-filtering, domain event subscribers (proposals, feed posts, WhatsApp non-OTP text, complaints, to-dos, doc/photo activity metadata), CLI `ai:reindex`, and `searchCrmKnowledge` tool.
- **Files:**
  - `apps/api/src/shared/events/appEvents.ts`, `apps/api/src/subscribers.ts` (modify — add ingestion events)
  - `apps/api/src/modules/assistant/application/rag/` (`chunker.ts`, `rrf.ts`, `indexer.service.ts`, `searchKnowledge.tool.ts`, `rag.test.ts`)
  - `apps/api/src/modules/assistant/infrastructure/knowledgeChunk.schema.ts` (create)
  - `apps/api/src/scripts/ai-reindex.ts` (create), `apps/api/package.json` (add `ai:reindex`)
- **Acceptance & Test Criteria:**
  - [x] Unchanged `contentHash` skips re-embedding; soft-deleted records (`deletedAt != null`) never appear in results; OTP messages are never indexed.
  - [x] RRF merges keyword (`VK-YYYY-NNNN`, phone numbers, SKUs) and vector hits accurately; non-member staff never retrieve another project's `TEAM` chunks; `hidesMoney` roles never retrieve `containsMoney: true` chunks.

### Slice 06: Reporting & Dashboard Tools
- **Dependencies:** Slice 05
- **Scope (S):** Expand `dashboard.public.ts` with actor-scoped summary methods (company counters, lead/proposal funnel, per-staff activity, overdue complaints/to-dos/ops); register `READ` reporting tools so the agent summarizes operational health and chains into permitted actions when asked.
- **Files:**
  - `apps/api/src/modules/dashboard/dashboard.public.ts`, `dashboard.container.ts` (modify)
  - `apps/api/src/modules/assistant/application/tools/reporting.tools.ts`, `reporting.tools.test.ts` (create)
  - `apps/api/src/container.ts` (pass `dashboard.contract` to `assistant`)
- **Acceptance & Test Criteria:**
  - [x] Roles without `dashboard: VIEW` do not receive org-wide dashboard tools; `hidesMoney` strips revenue/proposal rupee totals from tool outputs.

### Checkpoint 2 (After Slices 05–06)
- [x] RAG RRF, ACL filtering, and cited reporting queries pass all unit and integration tests.

---

## Phase 3: Domain Read + Write Tools Across All 6 Areas

### Slice 07: Sales & Customers — Leads & Customers Tools
- **Dependencies:** Slice 03
- **Scope (M):** Expand `leads.public.ts` and add `customers.public.ts` delegating to existing use cases; register tools to search/get leads & customers, create/update leads or customers, progress lead status, and log calls/visits (`WRITE_STANDARD`), while gating lead `LOST` / delete as `WRITE_APPROVAL`.
- **Files:**
  - `apps/api/src/modules/leads/leads.public.ts`, `leads.container.ts` (modify)
  - `apps/api/src/modules/customers/customers.public.ts` (create), `customers.container.ts` (modify)
  - `apps/api/src/modules/assistant/application/tools/leads-customers.tools.ts`, `leads-customers.tools.test.ts` (create)
- **Acceptance & Test Criteria:**
  - [x] `SALES` (`OWN` scope) can find, update, and log calls only on their own leads (`404` on another salesperson's lead); `SALES` with `isLead: true` or `OFFICE` (`ALL` scope) can act across leads.
  - [x] Marking a lead `LOST` creates a pending approval rather than mutating immediately.

### Slice 08: Sales & Customers — Proposals Tools
- **Dependencies:** Slice 07
- **Scope (S):** Expand `proposals.public.ts` to list/get proposals & line items, create/update draft proposals (`WRITE_STANDARD`), and send proposals (`WRITE_APPROVAL`).
- **Files:**
  - `apps/api/src/modules/proposals/proposals.public.ts`, `proposals.container.ts` (modify)
  - `apps/api/src/modules/assistant/application/tools/proposals.tools.ts`, `proposals.tools.test.ts` (create)
- **Acceptance & Test Criteria:**
  - [x] Preparing/updating a draft proposal runs immediately for authorized `proposals: EDIT` callers; marking/sending a proposal queues `WRITE_APPROVAL`; `hidesMoney` roles cannot read proposal totals.

### Slice 09: WhatsApp Inbox Read, Reply, Template & End-to-End Triage Tools
- **Dependencies:** Slice 07
- **Scope (M):** Expand `whatsapp.public.ts` with actor-scoped inbox methods (`listConversations`, `listMessages`, `findByPhone`, `listTemplates`, `markRead`, `resolve`, `sendReply`, `sendTemplate`); register WhatsApp tools enforcing `WhatsappAccess`, 24h window (`409` captured as partial failure or template suggestion), `WHATSAPP_OUTBOUND_ENABLED`, and batch/`ai.requireWhatsappApproval` approval gating.
- **Files:**
  - `apps/api/src/modules/whatsapp/whatsapp.public.ts`, `whatsapp.container.ts` (modify)
  - `apps/api/src/modules/assistant/application/tools/whatsapp.tools.ts`, `whatsapp.tools.test.ts` (create)
- **Acceptance & Test Criteria:**
  - [x] Unassigned salesperson cannot read or reply to another salesperson's thread or unmatched threads (`404`).
  - [x] **Flagship E2E test passes:** *"Review yesterday's WhatsApp inquiries, update matching leads, assign follow-ups, and reply to waiting customers"* resolves matches, updates leads, creates follow-ups, handles a `409` closed-window thread + an unmatched number as partial failures without aborting valid replies, and reports exact per-thread outcomes.

### Slice 10: Automated Admin WhatsApp Prompt Channel
- **Dependencies:** Slice 09
- **Scope (M):** Emit an `appEvents` event on non-duplicate inbound WhatsApp text messages without delaying webhook `200 OK`; add `findActiveAdminByPhone` on `identity.public.ts`; implement `HandleWhatsappAdminPromptUseCase` that automatically runs plain-text prompts (plus `APPROVE`, `CANCEL`, and `NEW CHAT`) whenever the sender phone belongs to an active `ADMIN`, replying back via `whatsapp.public.ts`.
- **Files:**
  - `apps/api/src/shared/events/appEvents.ts`, `apps/api/src/subscribers.ts` (modify)
  - `apps/api/src/modules/identity/identity.public.ts`, `identity.container.ts` (modify — `findActiveAdminByPhone`)
  - `apps/api/src/modules/whatsapp/application/usecases/whatsapp.usecases.ts`, `whatsapp.public.ts` (modify)
  - `apps/api/src/modules/assistant/application/whatsappCommand.usecase.ts`, `whatsappCommand.test.ts` (create)
- **Acceptance & Test Criteria:**
  - [x] Inbound texts from customers, unknown numbers, inactive Admins, or non-Admin staff (`SALES`/`HR`) stay normal inbox messages and trigger **zero** Agent runs or outbound replies.
  - [x] Plain-text messages (no prefix) from an active `ADMIN` phone automatically run `RunAssistantTurnUseCase` asynchronously, reply with outcomes on WhatsApp, and handle `APPROVE` / `CANCEL` / `NEW CHAT` end-to-end.

### Slice 11: Project Delivery — Projects, Feed & Operations Tools
- **Dependencies:** Slice 03
- **Scope (M):** Expand `projects.public.ts` and `operations.public.ts` for actor-scoped project/feed/timeline/ops reads, posting team updates, updating design/production stages & steps, payment clearance (`payments: EDIT`), and closing projects (`WRITE_APPROVAL`).
- **Files:**
  - `apps/api/src/modules/projects/projects.public.ts`, `projects.container.ts` (modify)
  - `apps/api/src/modules/operations/operations.public.ts`, `operations.container.ts` (modify)
  - `apps/api/src/modules/assistant/application/tools/projects-ops.tools.ts`, `projects-ops.tools.test.ts` (create)
- **Acceptance & Test Criteria:**
  - [x] Non-member staff get `"not found"` on restricted projects; stage/department rules and `payments` visibility match REST routes; `closeProject` requires `WRITE_APPROVAL`.

### Slice 12: Project Delivery — To-dos, Reminders & Document Attachment Tools
- **Dependencies:** Slice 11
- **Scope (M):** Expand `todos.public.ts`, `reminders.public.ts`, and `docs.public.ts` to list/create/update/complete project to-dos, run/create follow-up reminders, list project folders, and attach already-uploaded files (`publicId`) to project folders with `CLIENT`/`TEAM` visibility.
- **Files:**
  - `apps/api/src/modules/todos/todos.public.ts`, `todos.container.ts` (modify)
  - `apps/api/src/modules/docs/docs.public.ts`, `docs.container.ts` (modify)
  - `apps/api/src/modules/reminders/reminders.public.ts`, `reminders.container.ts` (modify)
  - `apps/api/src/modules/assistant/application/tools/todos-docs.tools.ts`, `todos-docs.tools.test.ts` (create)
- **Acceptance & Test Criteria:**
  - [x] Creating/completing to-dos and attaching uploaded files validate project membership and `todos` / `projects` `EDIT` permissions; deleting docs/to-dos triggers `WRITE_APPROVAL`.

### Slice 13: Project Delivery — Complaints Tools
- **Dependencies:** Slice 11
- **Scope (S):** Expand `complaints.public.ts` to list/get complaints, raise a complaint, assign a technician, resolve with notes/uploaded photos, and reopen (`WRITE_STANDARD`).
- **Files:**
  - `apps/api/src/modules/complaints/complaints.public.ts`, `complaints.container.ts` (modify)
  - `apps/api/src/modules/assistant/application/tools/complaints.tools.ts`, `complaints.tools.test.ts` (create)
- **Acceptance & Test Criteria:**
  - [x] Atomic status transitions (`409` on invalid concurrent state) are surfaced cleanly in the action ledger; `TECHNICIAN` can resolve assigned complaints but cannot reassign others' tickets.

### Slice 14: HR & Inventory — Attendance, Leave, Targets, Salary & Stocks Tools
- **Dependencies:** Slice 03
- **Scope (M):** Expand `hr.public.ts` and `stocks.public.ts` to read/update attendance, leave requests/approvals, monthly sales targets, draft salary/payroll sheets, and stock items/movements (`in`/`out`/`recount`). Gate payroll finalization, stock recount overwrites, and statutory `hrSettings` edits as `WRITE_APPROVAL`.
- **Files:**
  - `apps/api/src/modules/hr/hr.public.ts`, `hr.container.ts` (modify)
  - `apps/api/src/modules/stocks/stocks.public.ts`, `stocks.container.ts` (modify)
  - `apps/api/src/modules/assistant/application/tools/hr-stocks.tools.ts`, `hr-stocks.tools.test.ts` (create)
- **Acceptance & Test Criteria:**
  - [x] `HR` can manage attendance, leave, targets, and salary drafts (`hr-engine-is-pure` rule remains untouched); `OFFICE` can record stock in/out (`stocks: EDIT`) but cannot view `salary`; payroll finalization and stock recounts queue `WRITE_APPROVAL`.

### Slice 15: Administration — Users, Permissions Matrix & Settings Tools
- **Dependencies:** Slice 03
- **Scope (M):** Expand `identity.public.ts` and `settings.public.ts` and create `access.public.ts` to read/manage staff accounts, onboarding drafts, designations, the `PermissionMatrix`, and system settings. Gate user activation/deactivation, role changes, `access` matrix saves, and `settings` updates as `WRITE_APPROVAL`, enforcing Super-Admin rules on `ADMIN` accounts.
- **Files:**
  - `apps/api/src/modules/identity/identity.public.ts`, `identity.container.ts` (modify)
  - `apps/api/src/modules/access/access.public.ts` (create), `access.container.ts` (modify)
  - `apps/api/src/modules/settings/settings.public.ts`, `settings.container.ts` (modify)
  - `apps/api/src/modules/assistant/application/tools/admin.tools.ts`, `admin.tools.test.ts` (create)
- **Acceptance & Test Criteria:**
  - [x] Non-Admin/HR users cannot access employee or settings tools; `HR` cannot create/modify `ADMIN` or `HR` accounts or edit `settings`; non-Super-Admin `ADMIN` cannot demote/deactivate another `ADMIN`; matrix/settings writes always require `WRITE_APPROVAL`.

### Checkpoint 3 (After Slices 07–15)
- [x] All 6 capability areas (`Sales & customers`, `Project delivery`, `WhatsApp` + automated Admin WhatsApp channel, `HR & inventory`, `Administration`, `Reporting`) are wired, tested, and pass `depcruise` with zero layer violations.

---

## Phase 4: Security Hardening, Eval Suite & Pilot Release

### Slice 16: Multi-Role Security, Red-Team & E2E Workflow Eval Suite
- **Dependencies:** Slices 05–15
- **Scope (M):** Build automated Vitest evaluation and red-team suite testing all 12 staff roles + `CUSTOMER`, prompt-injection payloads embedded in WhatsApp messages / project comments / lead notes, idempotency replay safety, and server-verified outcome truthfulness on partial failures.
- **Files:**
  - `apps/api/src/modules/assistant/eval/` (`permissions.eval.test.ts`, `promptInjection.eval.test.ts`, `workflows.eval.test.ts`, `fixtures.ts`)
- **Acceptance & Test Criteria:**
  - [x] **Zero** unauthorized reads, writes, citations, or money fields leak across role/ownership boundaries (100% gate).
  - [x] Prompt-injection strings inside customer WhatsApp messages or feed posts never trigger unauthorized tool calls or bypass `WRITE_APPROVAL`.
  - [x] Re-running a step with an identical `idempotencyKey` never duplicates leads, to-dos, stock movements, or WhatsApp sends.

### Slice 17: Role Quick-Prompts, Token Budgets & Pilot Runbook
- **Dependencies:** Slice 16
- **Scope (S):** Add per-day token budget enforcement (`AI_DAILY_TOKEN_BUDGET`), structured observability log events (latency, tokens, tool failure codes, approval rates), role-filtered starter quick-prompts in API + Web UI, and pilot rollout/rollback runbook.
- **Files:**
  - `apps/api/src/modules/assistant/application/services/budgetGuard.ts` (create)
  - `apps/web/components/assistant/quick-prompts.tsx` (create)
  - `docs/assistant-pilot-release.md` (create)
- **Acceptance & Test Criteria:**
  - [x] Exceeding `AI_DAILY_TOKEN_BUDGET` or toggling `ai.enabled = false` cleanly blocks new runs (`429` / `503`) without corrupting open conversations.
  - [x] Full monorepo test & typecheck suite passes (`contracts`, `api`, `web`).
