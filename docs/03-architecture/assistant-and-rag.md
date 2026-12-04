# AI Assistant, Action Orchestrator & Hybrid RAG (planned)

Technical architecture for the **multi-role, read-and-write AI CRM agent** powered by the **OpenAI SDK** and **MongoDB Atlas** hybrid search. See [assistant](../02-product/assistant.md) for product capabilities, [ADR-0012](../adr/0012-ai-assistant-openai-atlas-rag.md) for architectural decisions, and [assistant-implementation](../04-roadmap/assistant-implementation.md) for the ordered build and test plan.

## 1. Six-layer system overview
Built natively on VaastuKitchenCRM's single-company stack (Express + MongoDB Atlas + Mongoose + Cloudinary + WA AGENT + OpenAI SDK):

| Layer | Responsibility in VaastuKitchenCRM |
|---|---|
| **1. Interaction** | REST + SSE endpoints under `/api/assistant` (staff JWT) **plus** automated plain-text WhatsApp channel for verified `ADMIN` phone numbers |
| **2. Security & permissions** | Live `PermissionMatrix` (`can`, `permission(role, section).scope`, `hidesMoney`), `projects.filterAccessible`, `WhatsappAccess`, and Super-Admin checks enforced across tools, reads, writes, RAG filters, and citations |
| **3. Orchestrator** | Multi-step ReAct + parallel tool-calling loop (`MAX_STEPS = 25`), durable approval pause/resume (`ai_pending_actions`), per-call outcome ledger (`ai_runs`) |
| **4. Capabilities** | Typed read/write CRM tools across Tiers 0–7 (`.public.ts` contracts only), hybrid RAG (`ai_knowledge_chunks`), working memory (`ai_conversations` / `ai_messages`) |
| **5. Guardrails** | Untrusted-data delimiters, risk-tiered approval gates, partial-failure isolation, server-verified `actionsTaken[]` / `partialFailures[]`, strict Zod envelope validation (up to 2 retries) |
| **6. Observability & evaluation** | Append-only `ai_audit_logs` (with before/after write snapshots), per-run traces/metrics, user feedback, Vitest unit + permission + red-team eval suite |

### Module placement & SDK choice
- **Tier 8 (`assistant`):** Added at the top of `MODULE_TIERS` in [apps/api/.dependency-cruiser.cjs](../../apps/api/.dependency-cruiser.cjs) and wired in [apps/api/src/container.ts](../../apps/api/src/container.ts), following standard `domain / application / infrastructure / interface` Clean Architecture and importing **only** `.public.ts` contracts from Tiers 0–7.
- **Direct OpenAI SDK behind ports:** `domain/` defines `LlmPort` and `EmbeddingPort`; `infrastructure/` implements them with the official `openai` Node SDK (`OPENAI_CHAT_MODEL` with parallel function calling + `text-embedding-3-small`) and a **no-op disabled adapter** when `OPENAI_API_KEY` is unset. Durable pause/resume for approvals is persisted directly in MongoDB (`ai_runs` + `ai_pending_actions`) without requiring LangChain or LangGraph.

## 2. End-to-end execution lifecycle (with partial-failure isolation)
Example: *"Review yesterday's WhatsApp inquiries, update the matching leads, assign follow-ups, and reply to customers who are waiting."*

| Step | What happens | Layer |
|---|---|---|
| 1 | Staff JWT authenticated (`role !== 'CUSTOMER'`); builds actor `{ id, role, isLead }` and checks `ai.enabled` (+ optional `AI_PILOT_ADMIN_ONLY`). | 1, 2 |
| 2 | Tool registry filters tool schemas to sections where `can(actor.role, section, requiredLevel)` holds (`VIEW` for reads, `EDIT` for writes). | 2, 3 |
| 3 | Orchestrator opens an `ai_runs` record (`RUNNING`) and enters the bounded loop (`MAX_STEPS = 25`), supporting parallel tool calls per turn. | 3 |
| 4 | Model calls read tools (`whatsapp.listConversations`, `whatsapp.listMessages`, `leads.search`) and resolves matched leads vs. unmatched numbers. | 3, 4 |
| 5 | Model invokes write tools (`leads.update`, `todos.create`, `whatsapp.sendReply` / `whatsapp.sendTemplate`) with deterministic `idempotencyKey = "${runId}:${step}:${callIdx}"`. | 3, 4 |
| 6 | **`WRITE_STANDARD` tools** execute via `.public.ts` use cases; any per-item failure (`404` out of scope, `409` 24h window closed, validation error) is caught and returned to the model as `{ ok: false, code, message }`—never aborting healthy items. **`WRITE_APPROVAL` tools** freeze exact arguments into `ai_pending_actions` (`PENDING`, 24h expiry) and pause those items for confirmation. | 4, 5 |
| 7 | Orchestrator validates the final response with `AssistantResponseSchema`, overwrites/verifies `actionsTaken[]`, `partialFailures[]`, and `pendingApprovals[]` directly from `ai_runs.actions[]` (preventing hallucinated success), redacts money fields if `hidesMoney(actor.role)`, and streams SSE events. | 5 |
| 8 | When the user confirms a pending approval (`POST /api/assistant/approvals/:id/confirm`), the frozen tool call executes under re-verified live permissions, updates `ai_runs`, and appends the result message. All steps write to `ai_audit_logs`. | 3, 6 |

## 3. Permissions (four enforcement boundaries)
Permissions are enforced server-side across all 12 staff roles (`ADMIN`, `HR`, `SALES`, `DESIGNER`, `TECHNICIAN`, `OFFICE`, `ESTIMATION`, `PRODUCTION`, `FACTORY`, `ACCOUNTS`, `DISPATCH`, `INSTALLATION`, plus `isLead` and Super Admin):

1. **Tool exposure:** A tool is exposed to the model only if `can(actor.role, tool.section, tool.level)` passes in the live `PermissionMatrix` (and role-specific guards pass, e.g. Super Admin for Admin user edits).
2. **Tool execution & approval resume:** Every tool validates arguments with Zod (`additionalProperties: false`) and re-checks live permissions at execution time (including when a queued `ai_pending_actions` item is confirmed later). Out-of-scope records return `"not found"`, never `"forbidden"`.
3. **Domain workflows & field redaction:** All reads and writes go through `.public.ts` contracts that enforce `OWN` vs. `ALL` scope (`isLead` widening included), `projects.filterAccessible`, `WhatsappAccess`, and `hidesMoney(actor.role)` (stripping order values, proposal totals, and payment fields when `payments` access is `NONE`).
4. **Retrieval & citation verification:** Atlas `$vectorSearch` and `$search` apply structural metadata filters (`deletedAt: null`, accessible `projectId` / `leadId` sets, `visibility`), and every returned `ref` citation is re-checked before emission.

## 4. Orchestrator, action ledger & structured output
- **Bounded multi-step loop:** `MAX_STEPS = 25`, per-run token ceiling, and wall-clock timeout. Parallel tool calls within one model turn execute concurrently (`Promise.allSettled`) with bounded concurrency (`MAX_PARALLEL_TOOLS = 5`).
- **Non-throwing tool boundary & partial-failure ledger:** Tool adapters catch domain `AppError`s and persist an entry in `ai_runs.actions[]`:
  `{ callId, step, toolName, targetRef?, riskTier, status: 'SUCCEEDED' | 'FAILED' | 'SKIPPED' | 'PENDING_APPROVAL', beforeSummary?, afterSummary?, errorCode?, errorMessage?, idempotencyKey }`.
- **Truthful response envelope (`AssistantResponseSchema`):**
  - Model produces `{ answer, citations[], needsClarification }`.
  - Backend attaches authoritative `{ actionsTaken[], partialFailures[], pendingApprovals[], retrievalFound, citationsValid }` from `ai_runs.actions[]` and verified chunk/entity IDs. Zod validation failures retry up to **2** times.

## 5. Complete tool catalog & risk tiers

| Capability area | Backing modules (`.public.ts`) | Section & level | Key tools (read + write) | Risk tier |
|---|---|---|---|---|
| **Sales & customers** | `leads`, `customers`, `proposals` | `leads`, `customers`, `proposals` (`VIEW` / `EDIT`) | Search/get leads & customers; create/update lead or customer; progress lead stage; log call/visit/design note; list/get proposals; create/update draft proposal | Reads: `READ`<br>Create/update/log/draft: `WRITE_STANDARD`<br>Lead `LOST`, delete, or send proposal (`SENT`): `WRITE_APPROVAL` |
| **Project delivery** | `projects`, `operations`, `todos`, `reminders`, `docs`, `complaints` | `projects`, `production`, `todos`, `complaints` (`VIEW` / `EDIT`) | Search/get projects, feed, timeline & ops stages; update project/ops stage, step, or payment clearance (`payments: EDIT`); create/update/complete to-dos; run/schedule follow-up reminders; list folders & attach uploaded docs; list/get/raise/assign/resolve/reopen complaints | Reads: `READ`<br>Stage/step/to-do/doc-attach/complaint raise-assign-resolve: `WRITE_STANDARD`<br>Close project, delete post/doc/todo: `WRITE_APPROVAL` |
| **WhatsApp** | `whatsapp`, `leads`, `todos` | `whatsapp` (`VIEW` / `EDIT`) | List conversations (`OPEN`/`RESOLVED`, `unmatchedOnly`, date range), get messages, find by phone, list approved templates; mark read, resolve/reopen; send single reply (24h window check) or approved template; create lead or follow-up from conversation | Reads: `READ`<br>Mark read, resolve, create follow-up/lead, single reply/template (default): `WRITE_STANDARD`<br>Batch sends (`>1` recipient) or when `ai.requireWhatsappApproval = true`: `WRITE_APPROVAL` |
| **HR & inventory** | `hr`, `stocks` | `attendance`, `employees`, `salary`, `leave`, `hrSettings`, `stocks` (`VIEW` / `EDIT`) | Read attendance/board, leave balances, salary/payroll sheets, monthly targets, stock items & movements; log/update attendance, approve/update leave, set monthly targets, prepare/update draft salary/payroll, record stock in/out/recount | Reads: `READ`<br>Attendance/target/leave/stock in-out: `WRITE_STANDARD`<br>Finalize payroll, stock recount overwrite, statutory `hrSettings` edits: `WRITE_APPROVAL` |
| **Administration** | `identity`, `hr`, `access`, `settings` | `employees`, `settings`, `hrSettings` (`VIEW` / `EDIT` + code guards) | List/get staff, roles, designations, onboarding drafts, access matrix & system settings; create/update staff or onboarding draft, toggle staff active, update access matrix, update system settings | Reads: `READ`<br>Onboarding draft create/update: `WRITE_STANDARD`<br>Activate/deactivate user, role/Admin changes, save `access` matrix, update `settings`: `WRITE_APPROVAL` |
| **Reporting & RAG** | `dashboard`, `assistant` (RAG) | `dashboard` (`VIEW`) + caller's allowed sections | Read dashboard counters, sales/proposal funnels, staff activity, overdue summaries; `searchCrmKnowledge` hybrid RAG; chain directly into authorized write tools when asked to act on findings | `READ` (follow-up actions use each write tool's tier) |

- **No raw DB, shell, or arbitrary HTTP tools** are ever exposed to the model.
- **Required `.public.ts` & event additions:**
  - Create `access.public.ts` and `customers.public.ts`; expand `whatsapp.public.ts`, `docs.public.ts`, `stocks.public.ts`, and `dashboard.public.ts` (currently empty) plus actor-scoped read/write methods on `leads`, `proposals`, `projects`, `operations`, `todos`, `complaints`, `hr`, `identity`, `settings`, and `reminders` `.public.ts`—delegating directly to each module's existing use cases so validation, timelines, and side effects stay in one place.
  - Emit RAG ingestion events on [appEvents.ts](../../apps/api/src/shared/events/appEvents.ts) (`lead.updated`, `proposal.updated`, `project.postCreated`, `project.postDeleted`, `doc.registered`, `doc.deleted`, `complaint.updated`, `todo.updated`, `whatsapp.messageStored`) and subscribe in `subscribers.ts`.

## 6. Hybrid retrieval (CRM text, WhatsApp text & activity metadata)
- **Indexed text sources:** Proposals (title, items, notes, terms), Project Feed (`CLIENT`/`TEAM` posts & comments), WhatsApp text/template message bodies (excluding OTPs), To-dos (title, notes, comments), Complaints (description, resolution, comments), and Lead notes/calls/visits.
- **Activity metadata for binary files & media (no binary parsing/OCR):** PDFs, Word/CAD files (`.dwg`, `.dxf`, `.skp`), and images/voice notes are never parsed or OCR'd; the indexer stores concise activity text (e.g., `"{actor} shared doc '{name}' in '{folder}' on '{project}'"` or `"Inbound WhatsApp [Image] from {phone}: {caption}"`).
- **Chunking & deduplication:** ~300–800 tokens with overlap, prepended context header, SHA-256 `contentHash`, soft-delete via `deletedAt`, and idempotent CLI backfill (`pnpm --filter @vastu/api ai:reindex`).
- **Query pipeline:** Standalone query rewrite -> structural ACL pre-filter (`deletedAt: null`, permitted `projectId` / `leadId` / `visibility`, money-redacted text when `hidesMoney(actor.role)`) -> parallel Atlas `$vectorSearch` (top 20) + Atlas `$search` BM25 (top 20) -> TypeScript RRF (`k = 60`, top 8 chunks) -> untrusted-evidence delimiters + verified `ref` citations.

## 7. Memory
- **Working memory:** `ai_conversations` + `ai_messages`; threads >20 messages roll older turns into `conversation.summary`.
- **Live state rule:** Mutable CRM facts (lead stages, balances, stock counts, 24h WhatsApp window status, permissions) are **never** trusted from conversation memory—always fetched live via tools before acting.

## 8. MongoDB collections
All assistant schemas live inside `apps/api/src/modules/assistant/infrastructure/`:

| Collection | Key fields |
|---|---|
| `ai_conversations` | `userId`, `title`, `summary`, `lastMessageAt`, `deletedAt` |
| `ai_messages` | `conversationId`, `runId?`, `role` (`user`/`assistant`), `content`, `citations[]`, `actionsTaken[]`, `partialFailures[]`, `pendingApprovalIds[]`, `feedback?`, `createdAt` |
| `ai_runs` | `conversationId`, `userId`, `userRole`, `status` (`RUNNING`/`AWAITING_APPROVAL`/`COMPLETED`/`PARTIAL`/`FAILED`), `step`, `actions[]` (per-call ledger + idempotency keys), `startedAt`, `finishedAt` |
| `ai_pending_actions` | `runId`, `conversationId`, `requestedById`, `toolName`, `section`, `frozenArgs`, `previewSummary`, `status` (`PENDING`/`APPROVED`/`REJECTED`/`EXPIRED`/`EXECUTED`/`FAILED`), `decidedById?`, `decidedAt?`, `expiresAt` (24h TTL check) |
| `ai_knowledge_chunks` | `sourceType`, `entityId`, `projectId?`, `leadId?`, `conversationId?`, `visibility` (`CLIENT`/`TEAM`/`STAFF_SCOPED`/`ADMIN_ONLY`), `containsMoney`, `title`, `text`, `embedding[]`, `contentHash`, `deletedAt` |
| `ai_audit_logs` | Append-only: `userId`, `userRole`, `runId`, `query`, `actions[]` (with redacted before/after snapshots), `retrievedChunkIds[]`, `promptTokens`, `completionTokens`, `latencyMs`, `createdAt` |

## 9. API surface (REST + SSE)
Authenticated staff (`authenticate` + non-`CUSTOMER` guard + `ai.enabled` check):
- `GET /api/assistant/status` — availability, active pilot/approval flags, and role-filtered quick-prompts.
- `POST /api/assistant/conversations` / `GET /api/assistant/conversations` — create / list own threads.
- `GET /api/assistant/conversations/:id` / `DELETE /api/assistant/conversations/:id` — load thread (messages + pending approvals) / soft-delete.
- `POST /api/assistant/conversations/:id/messages` — **SSE stream** (`status`, `tool_call`, `tool_result`, `delta`, `citation`, `approval_required`, `done`, `error`).
- `POST /api/assistant/approvals/:id/confirm` — re-verifies caller permissions, executes frozen action(s) idempotently, updates run/thread.
- `POST /api/assistant/approvals/:id/reject` — marks pending action `REJECTED` and records audit entry.
- `POST /api/assistant/messages/:id/feedback` — thumbs up/down + optional reason.
- `POST /api/assistant/reindex` — `ADMIN`-only idempotent RAG backfill trigger.

### Automated WhatsApp channel (`ADMIN` numbers only, no prefix)
1. `HandleWhatsappWebhookUseCase` (`Tier 6`) persists a non-duplicate inbound text message and emits `whatsapp.inboundTextReceived` on `appEvents` **after** persistence; `POST /api/whatsapp/webhook` still returns `200 OK` immediately (`<50ms`).
2. `subscribers.ts` invokes `HandleWhatsappAdminPromptUseCase` (`Tier 8`) asynchronously (`setImmediate`).
3. `HandleWhatsappAdminPromptUseCase` checks `identity.findActiveAdminByPhone(customerPhone)`. Non-matching, inactive, customer, or non-`ADMIN` staff numbers return immediately—leaving normal customer inbox behavior untouched.
4. For an active `ADMIN` sender, plain text runs `RunAssistantTurnUseCase` automatically (with `APPROVE` / `CANCEL` resolving pending `WRITE_APPROVAL` items in that thread and `NEW CHAT` starting a fresh thread), sending a formatted reply (`<= 4000` chars) back via `whatsapp.public.ts` inside the open 24-hour window.

## 10. Guardrails, switches & operational controls
- **Settings & env:** `ai.enabled` and `ai.requireWhatsappApproval` in `settings`; `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL`, `OPENAI_EMBEDDING_MODEL`, `AI_PILOT_ADMIN_ONLY`, `AI_DAILY_TOKEN_BUDGET` in `.env`. Respects existing `WHATSAPP_OUTBOUND_ENABLED` pause switch automatically.
- **Hard caps:** `MAX_STEPS = 25`, `MAX_PARALLEL_TOOLS = 5`, max 8 RAG chunks per search, per-user rate limit, daily token budget gate, and 24-hour expiry on `ai_pending_actions`.
- **Prompt-injection defence:** Delimit untrusted CRM/WhatsApp/feed content; never derive permissions or approval overrides from text; freeze `WRITE_APPROVAL` arguments server-side so user confirmation executes the exact inspected payload.

## 11. Observability & test gates
- **Metrics:** p50/p95 latency, tokens/cost per run, tool success vs. partial-failure rate, approval conversion rate, schema-retry rate.
- **Automated test gates (required for every slice in [assistant-implementation](../04-roadmap/assistant-implementation.md)):**
  - *Architecture:* `dependency-cruiser` passes (`assistant` imports only `.public.ts` of Tiers 0–7; zero cycles).
  - *Permissions & red-team (100% gate):* Cross-role (`SALES` A vs. `SALES` B, `HR`, `DESIGNER`, `TECHNICIAN`, `OFFICE`, `ACCOUNTS` vs. non-`payments` roles, `CUSTOMER` blocked) and prompt-injection fixtures prove zero unauthorized reads, zero unauthorized writes, and zero money leakage.
  - *Workflow & partial-failure correctness:* Multi-step runs (e.g. WhatsApp inquiry triage -> lead update -> follow-up task -> reply) verify idempotency on retry, partial-failure isolation when one item fails (`409` / `404`), and exact alignment between `ai_runs.actions[]` and reported `actionsTaken[]` / `partialFailures[]`.
