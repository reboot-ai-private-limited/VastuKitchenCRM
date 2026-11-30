# AI Assistant & Hybrid RAG (planned)

Technical architecture for the **V1 Admin-only, read-only** AI CRM assistant powered by the **OpenAI SDK** and **MongoDB Atlas** hybrid search. See [assistant](../02-product/assistant.md) for product behaviour and [ADR-0012](../adr/0012-ai-assistant-openai-atlas-rag.md) for architectural decisions.

## 1. Six-layer system overview
Adapted directly to VastuKitchenCRM's single-company stack (Express + MongoDB Atlas + Mongoose + Cloudinary + OpenAI SDK — no PostgreSQL, multi-tenant schema, or Redis required in V1):

| Layer | Responsibility in VastuKitchenCRM |
|---|---|
| **1. Interaction** | REST + SSE endpoints under `/api/assistant`, JWT auth, request context `{ userId, role, sessionId }` |
| **2. Security & permissions** | Single policy layer (`authorize`, `scopeFor`, `projects.filterAccessible`) enforced across tools, DB reads, retrieval filters, and citations |
| **3. Orchestrator** | Single bounded ReAct loop (`MAX_STEPS = 6`), tool routing, per-step `ai_runs` state persistence |
| **4. Capabilities** | Read-only CRM tools (`.public.ts` contracts), hybrid RAG (`ai_knowledge_chunks`), working memory (`ai_conversations` / `ai_messages`) |
| **5. Guardrails** | Untrusted-data delimiters, strict Zod response envelope validation (up to 2 retries), grounding & leak checks (V2: risk-tiered approval gates) |
| **6. Observability & evaluation** | Append-only `ai_audit_logs`, per-run traces/metrics, user feedback, Vitest eval + red-team suite |

### Module placement & SDK choice
- **Planned Tier 8 (`assistant`):** Top of `MODULE_TIERS` in `apps/api/.dependency-cruiser.cjs`, wired in `apps/api/src/container.ts`, following standard `domain / application / infrastructure / interface` anatomy and importing **only** `.public.ts` contracts from Tiers 0–7.
- **Direct OpenAI SDK behind ports:** `domain/` defines `LlmPort` and `EmbeddingPort`; `infrastructure/` implements them with the official `openai` Node SDK (`OPENAI_CHAT_MODEL` + `text-embedding-3-small`) and a **no-op disabled adapter** when `OPENAI_API_KEY` is unset. No LangChain or LangGraph in V1.

## 2. Request lifecycle
Example: Admin asks *"What countertop did Sharma approve, who shared the latest drawing, and is procurement complete?"*

| Step | What happens | Layer |
|---|---|---|
| 1 | JWT authenticated; API builds `{ userId, role: 'ADMIN', sessionId }`. | 1 |
| 2 | Policy layer resolves allowed tools (read-only V1 toolset) and scope. | 2, 3 |
| 3 | Orchestrator starts an `ai_runs` record and calls OpenAI with conversation history + tool schemas. | 3 |
| 4 | Model calls live tools (`projects`, `todos`, `docs` metadata) and `searchCrmKnowledge`. | 3, 4 |
| 5 | Hybrid search applies metadata/ACL filters inside Atlas `$vectorSearch` + `$search`, merges with RRF. | 2, 4 |
| 6 | Orchestrator validates the model's final JSON against `AssistantResponseSchema` (Zod), checks citations/grounding, and emits SSE events. | 5 |
| 7 | `ai_messages` and append-only `ai_audit_logs` are written with tool calls, chunk IDs, latency, and token usage. | 6 |

## 3. Permissions (four enforcement points)
Even though V1 is gated to `ADMIN`, the architecture enforces permissions at four boundaries so multi-role expansion in V2 cannot bypass controls:

1. **Tool selection:** Orchestrator only exposes tools permitted for `actor.role`.
2. **Tool execution:** Each tool validates args via Zod (`additionalProperties: false`) and checks policy (`scopeFor`, `projects.filterAccessible`); inaccessible records return `"not found"`, never `"forbidden"`.
3. **Database reads:** All CRM reads go through existing scoped `.public.ts` contracts (never raw collection queries from the model).
4. **Retrieval & output leak check:** Hard metadata filter `{ deletedAt: null, projectId?, visibility? }` runs **inside** Atlas `$vectorSearch` and `$search`, and citations are re-verified before returning.

## 4. Orchestrator & structured output
- **Bounded ReAct loop:** Max **6** steps per run, token ceiling, and wall-clock timeout. Each step saves `{ step, toolName, args, resultSummary }` in `ai_runs` for traceability and safe failure recovery.
- **Routing without multiple agents:** Tool choice handles routing across leads, proposals, projects, complaints, stocks, HR, and RAG. Split into sub-agents only if a measured prompt-size, isolation, or parallelism need arises.
- **Strict Zod response envelope:** Every final turn validates against a single envelope (`answer`, `citations[]`, `actionsTaken[]`, `pendingApprovals[]`, `needsClarification`, plus verifiable signals `retrievalFound` / `citationsValid` instead of relying on self-reported confidence). Validation failures feed the Zod error back to the model for up to **2** retries before returning a plain error.

## 5. Tools & risk tiers
| Group | V1 tools (read-only `.public.ts` contracts) | Risk |
|---|---|---|
| Leads | Search leads, lead detail, call/visit/timeline history | `LOW` |
| Proposals | List/get proposals, line items, totals, sent/seen status | `LOW` |
| Projects & Feed | Search projects, stage/designStage, Client/Team posts, comments, timeline | `LOW` |
| To-dos | Project lists, to-do counts, overdue/my-style filters | `LOW` |
| Docs (metadata only) | Folder tree, file metadata (`name`, `kind`, `visibility`, `uploadedBy`, `createdAt`) | `LOW` |
| Complaints | List/get tickets, status, assignee, history | `LOW` |
| Stocks & HR | Stock items (`LOW`/`OUT`), movements, today's attendance, dashboard counters | `LOW` |
| Knowledge RAG | `searchCrmKnowledge` (hybrid RRF over CRM text & activity metadata) | `LOW` |

- **No raw DB or arbitrary HTTP tools** are ever exposed to the model.
- **Idempotency:** Every tool call carries `idempotencyKey = "${runId}:${step}"` (essential when write tools arrive in V2).
- **Contract & event additions required for implementation:** Expand [docs.public.ts](../../apps/api/src/modules/docs/docs.public.ts) (currently empty) with read-only metadata methods; add read lookup helpers on `proposals`, `projects`, `todos`, `complaints`, and `stocks` `.public.ts`; emit ingestion events in [appEvents.ts](../../apps/api/src/shared/events/appEvents.ts) (`doc.registered`, `doc.updated`, `doc.deleted`, `project.postCreated`, `project.postDeleted`, `proposal.sent`, `complaint.updated`, `todo.updated`) and subscribe in [subscribers.ts](../../apps/api/src/subscribers.ts).

## 6. Hybrid retrieval (CRM text & activity metadata — NO file-content parsing)
RAG is a **retrieval pipeline**, not a data store, and **Reciprocal Rank Fusion (RRF)** merges ranked search results—it is not an agent decision framework.

### What is indexed in V1 (and what is explicitly excluded)
- **Indexed text sources:** Proposals (title, line items, notes, terms, customer snapshot), Project Feed (`CLIENT`/`TEAM` posts & comments), To-dos (title, notes, comments), Complaints (description, resolution notes, history), and Lead notes/calls/visits.
- **Activity & metadata records for files, images, complaints, and to-dos:** No binary files, PDFs, Word docs, CAD files (`.dwg`, `.dxf`, `.skp`), or images are downloaded, parsed, or OCR'd. Instead, the indexer records concise activity/metadata text such as:
  - `"{actor} shared doc '{name}' ({format}) in folder '{folderPath}' ({visibility}) on '{projectName}'"`
  - `"{actor} posted {n} photo(s) in {visibility} tab on '{projectName}': {caption}"`
  - `"{actor} raised complaint on '{projectName}' ({n} photo(s)): {description}"`
  - `"{actor} created/completed to-do '{title}' in '{listName}' on '{projectName}'"`
- **Contextual prepending & chunking:** Split long text (~300–800 tokens with overlap), prepending a one-line context header (e.g., `"Project: Sharma's Kitchen | Client post | 2026-11-12 by Priya"`). Stamp a SHA-256 `contentHash` so unchanged records are never re-embedded. Updates re-index; deletes set `deletedAt`.
- **Backfill:** Idempotent CLI script `pnpm --filter @vastu/api ai:reindex` in `apps/api/src/scripts/`.

### Query pipeline
1. **Rewrite:** Turn the user's follow-up + recent chat turns into a standalone search query.
2. **Pre-filter:** Apply `{ deletedAt: null }` plus structural ACL filters inside **both** searches.
3. **Hybrid search:** Run Atlas `$vectorSearch` (top 20) and Atlas `$search` BM25 (top 20) in parallel via `Promise.all` (so exact customer names, phone numbers, SKUs, filenames, and `VK-YYYY-NNNN` codes match alongside semantic queries).
4. **App-level RRF:** Merge lists in TypeScript (`score = sum(1 / (60 + rank))`, `k = 60`), keeping the top **8** chunks (works on every Atlas tier including M0/Flex and is unit-testable with fakes).
5. **Cited generation:** Pass chunks inside untrusted-evidence delimiters; require exact `ref` citations (`LEAD`, `PROPOSAL`, `PROJECT`, `POST`, `DOC`, `TODO`, `COMPLAINT`, `STOCK` — no `page`).

## 7. Memory
- **V1 (Working memory only):** `ai_conversations` + `ai_messages`; once a thread exceeds ~20 messages, older turns are summarized into `conversation.summary` to bound prompt size.
- **Never store mutable CRM facts in memory:** Lead statuses, proposal totals, and stock balances always come live from CRM tools.
- **V2+ (Preferences & long-term notes):** User preferences (`key/value`) and scoped long-term notes (separate post-chat extraction step, confidence threshold, expiry/consolidation, user view/edit/delete).

## 8. MongoDB collections
All assistant collections live in `assistant/infrastructure/`:

| Collection | Key fields |
|---|---|
| `ai_conversations` | `userId`, `title`, `summary`, `lastMessageAt`, `deletedAt` |
| `ai_messages` | `conversationId`, `role` (`user`/`assistant`), `content`, `citations[]` (`{ kind, id, label, postId? }`), `feedback?` (`up`/`down`, `reason`), `createdAt` |
| `ai_runs` | `conversationId`, `userId`, `status`, `step`, `steps[]` (`tool`, `args`, `resultSummary`), `startedAt`, `finishedAt` |
| `ai_knowledge_chunks` | `sourceType`, `entityId`, `projectId?`, `leadId?`, `visibility` (`CLIENT`/`TEAM`/`ADMIN_ONLY`), `title`, `text`, `embedding[]`, `contentHash`, `deletedAt` — Atlas Vector Search + Atlas Search indexes |
| `ai_audit_logs` | Append-only: `userId`, `runId`, `query`, `toolCalls[]`, `retrievedChunkIds[]`, `promptTokens`, `completionTokens`, `latencyMs`, `createdAt` |

**Structural ACL metadata:** Never denormalize mutable `memberIds[]` onto `ai_knowledge_chunks`; tag only structural fields (`projectId`, `leadId`, `visibility`).

## 9. API surface (Admin-only, REST + SSE)
- `GET /api/assistant/status` — availability (`ai.enabled` + OpenAI key present) and quick-prompts.
- `POST /api/assistant/conversations` / `GET /api/assistant/conversations` — create / list own threads.
- `GET /api/assistant/conversations/:id` / `DELETE /api/assistant/conversations/:id` — load history / soft-delete.
- `POST /api/assistant/conversations/:id/messages` — **SSE stream** (`status`, `delta`, `citation`, `done`, `error`).
- `POST /api/assistant/messages/:id/feedback` — record thumbs up/down + reason.
- `POST /api/assistant/reindex` — trigger idempotent knowledge backfill.

## 10. Guardrails, settings & early decisions
- **Settings & env:** `ai.enabled` toggle in [settings](settings.md); `OPENAI_API_KEY`, `OPENAI_CHAT_MODEL`, `OPENAI_EMBEDDING_MODEL` in `.env`.
- **Hard caps:** Max 6 tool steps, max 8 retrieved chunks, dedicated Express rate limiter, daily token budget checked before starting a run.
- **Prompt-injection hygiene:** Delimit CRM/feed text as untrusted evidence; system prompt ignores instructions inside retrieved text; read-only V1 prevents any side effect.
- **Early decisions before production:** Confirm OpenAI API zero-data-retention / DPDP Act compliance for customer names & phone numbers, set per-day token budgets, and define audit retention window.

## 11. Observability, evaluation & build order
- **Metrics & traces:** Track p50/p95 latency, cost/tokens per run, tool error rate, schema-retry rate, and "could not find" rate.
- **Vitest eval & red-team suite (mandatory before V2):** Fixed fixture set measuring:
  - *Permissions (100% release gate):* Simulated cross-role (`HR`, `SALES`, `DESIGNER`, `TECHNICIAN`, `CUSTOMER`) and prompt-injection attempts return 0 unauthorized chunks/fields.
  - *Retrieval & faithfulness:* Recall@k / MRR on CRM text & activity metadata, conflict flagging, schema validity, and clean abstention when evidence is absent.

| Phase | Scope | Exit criteria |
|---|---|---|
| **V1 (first build)** | Admin-only, read-only Tier-8 `assistant`, live CRM read tools + CRM/activity hybrid RAG, `ai_runs` + `ai_audit_logs`, SSE chat, Vitest evals | Eval + red-team checks pass; Admin answers operational & activity questions with valid `ref` citations |
| **V2+** | Multi-role RBAC/ABAC live scoping, write tools + `ai_pending_actions` approval gates, user preferences & long-term memory, background jobs, mobile Voice-to-CRM, scheduled digests | Zero ACL leakage across all 7 roles; high-risk writes freeze args and require approval |

## 12. Future work (V2+)
- **Multi-role RBAC + ABAC live enforcement:** Resolve `scopeFor` + `projects.filterAccessible` at request time across all 7 roles.
- **Write tools & risk-tiered approvals (`ai_pending_actions` + optional LangGraph):** `LOW` (immediate + before/after audit), `MEDIUM` (in-chat preview confirm), `HIGH` (frozen args, approver role, 24h expiry — e.g. deletes, bulk updates, outbound WhatsApp). Adopt LangGraph only if durable pause/resume workflows need it.
- **Cross-encoder reranker & native `$rankFusion`:** Add if measured Recall@k/MRR on larger corpora warrants it.
- **Personalization & long-term memory (`ai_memories`):** Preferences + extracted notes with confidence, expiry, and user edit/delete controls.
- **Background queue, Voice-to-CRM & Customer WhatsApp concierge.**
