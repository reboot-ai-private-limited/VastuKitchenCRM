# ADR-0012: AI Assistant via OpenAI SDK and MongoDB Atlas Hybrid RAG

**Status:** Proposed

## Context
The CRM holds structured operational state (leads, proposals, projects, to-dos, complaints, stocks, attendance) plus unstructured text in project feeds and activity metadata for shared files, photos, and tickets. We want an AI assistant that answers multi-part questions with verifiable citations while respecting module boundaries, strict server-side permissions, and our single-company Express + MongoDB Atlas stack.

## Decision
1. **New Tier-8 `assistant` module:** Place the assistant at the top of `MODULE_TIERS` in `apps/api/.dependency-cruiser.cjs`, consuming only `.public.ts` contracts from Tiers 0–7.
2. **Official `openai` SDK directly (no LangChain or LangGraph in V1):** Define `LlmPort` and `EmbeddingPort` in `domain/` and implement them with the OpenAI Node SDK (tool calling + `text-embedding-3-small`), with a no-op adapter when `OPENAI_API_KEY` is unset. Use a single bounded ReAct orchestrator persisting per-step run state (`ai_runs`) and validating responses with a strict Zod envelope; revisit LangGraph in V2 only if durable pause/resume approval flows require it.
3. **MongoDB Atlas for storage + hybrid search (no separate vector DB, PostgreSQL, or Redis in V1):** Store conversations, messages, run state, append-only audit logs, and `ai_knowledge_chunks` in MongoDB. Run Atlas `$vectorSearch` and Atlas `$search` (BM25) in parallel and merge with app-level Reciprocal Rank Fusion (RRF) so it works across Atlas tiers and stays unit-testable.
4. **Admin-only, read-only V1 with 4-point permission design:** Gate all V1 routes to `ADMIN` with `LOW`-risk read-only tools only, while stamping structural visibility metadata (`projectId`, `leadId`, `visibility`) on chunks from day one so V2 multi-role enforcement needs no re-indexing.
5. **CRM records and activity metadata only (no document or image content chat):** Index CRM text fields (proposals, feeds, notes, complaints, to-dos) and activity/metadata events for shared docs and photos (e.g., *"{user} shared doc X"* / *"{user} posted 3 photos"*). Do **not** download, parse, OCR, or chat over the contents of PDFs, Word/CAD files, or images.

## Consequences
+ Zero extra databases or queues to deploy on the VPS; MongoDB Atlas handles records, keywords, vectors, and audit logs.
+ Clean Architecture, `dependency-cruiser`, and Zod contracts stay intact and unit-testable with in-memory fakes.
+ Strict read-only V1 and no binary file parsing eliminate write-path risk and OCR/parsing complexity while establishing the audit log and Vitest eval baseline needed before V2.
− Questions requiring reading text inside uploaded PDFs or photos are out of scope by design (users click the cited `ref` to view the file directly).
− Multi-role ACL scoping, write approvals (`ai_pending_actions`), and long-term user memory remain planned V2+ work.
