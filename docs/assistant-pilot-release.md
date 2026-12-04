# Vaastu Agent — Pilot Release & Operations Runbook

Operational runbook for rolling out, monitoring, and pausing **Vaastu Agent** across Web (`/assistant`) and the automated Admin WhatsApp prompt channel.

Related docs:
- [Product Specification](./02-product/assistant.md)
- [Architecture & Hybrid RAG](./03-architecture/assistant-and-rag.md)
- [ADR-0012](./adr/0012-ai-assistant-openai-atlas-rag.md)
- [Implementation Tracker](./04-roadmap/assistant-implementation.md)

---

## 1. Environment Variables (`apps/api/.env`)

```env
# OpenAI credentials (never commit or paste into chat)
OPENAI_API_KEY=sk-proj-...
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_CHAT_MODEL=gpt-4o-mini
OPENAI_EMBEDDING_MODEL=text-embedding-3-small

# Pilot & cost guardrails
AI_PILOT_ADMIN_ONLY=true
AI_DAILY_TOKEN_BUDGET=500000
```

- When `OPENAI_API_KEY` is omitted, the API boots normally and `GET /api/assistant/status` returns `configured: false`.
- Keep `AI_PILOT_ADMIN_ONLY=true` during Stage 1 (Admin pilot); switch to `false` for Stage 2 (all authorized staff roles).

---

## 2. MongoDB Atlas Search & Vector Indexes

Create two indexes on the `ai_knowledge_chunks` collection in MongoDB Atlas before enabling production Hybrid RAG:

1. **Atlas Vector Search index** (`ai_knowledge_vector`):
   ```json
   {
     "fields": [
       {
         "type": "vector",
         "path": "embedding",
         "numDimensions": 1536,
         "similarity": "cosine"
       },
       { "type": "filter", "path": "deletedAt" },
       { "type": "filter", "path": "sourceType" },
       { "type": "filter", "path": "projectId" },
       { "type": "filter", "path": "leadId" },
       { "type": "filter", "path": "containsMoney" }
     ]
   }
   ```
2. **Atlas Lucene Search index** (`ai_knowledge_keyword`):
   ```json
   {
     "mappings": {
       "dynamic": false,
       "fields": {
         "text": { "type": "string" },
         "title": { "type": "string" },
         "header": { "type": "string" },
         "deletedAt": { "type": "date" },
         "sourceType": { "type": "token" },
         "projectId": { "type": "token" },
         "leadId": { "type": "token" },
         "containsMoney": { "type": "boolean" }
       }
     }
   }
   ```

Backfill existing records idempotently at any time:
```powershell
pnpm --filter @vastu/api ai:reindex
```

---

## 3. Staged Rollout Checklist

1. **Stage 1 — Admin Pilot (`AI_PILOT_ADMIN_ONLY=true`):**
   - Verify `Settings -> Assistant -> ai.enabled = true` and `ai.requireWhatsappApproval = true` (recommended for week 1).
   - Test Web `/assistant` across reporting, leads/proposals, project delivery, HR/inventory, and admin approvals.
   - Test **Automated Admin WhatsApp Channel**: from an active `ADMIN` user's registered phone number, send a plain-text message to the connected business number (`+91 90885 76170` · *Reboot AI*). Confirm:
     - Plain text runs Vaastu Agent automatically (no `/ai` prefix needed).
     - `APPROVE` / `YES` executes the latest pending approval; `CANCEL` / `NO` rejects it; `NEW CHAT` starts a fresh thread.
     - Customer and non-Admin messages remain ordinary WhatsApp inbox threads and never trigger Vaastu Agent.
2. **Stage 2 — Staff Rollout (`AI_PILOT_ADMIN_ONLY=false`):**
   - Verify role-scoped starter prompts and `hidesMoney` redaction (`DESIGNER`, `FACTORY`, `DISPATCH`, `INSTALLATION`, `TECHNICIAN`, `HR`).
   - Monitor structured logs (`event: "assistant.turn.completed"`) for latency, `failureCodes`, and token consumption.

---

## 4. Emergency Kill-Switches & Rollback

No deployment or restart is required to pause Vaastu Agent:

- **Pause all Vaastu Agent turns immediately (Web + WhatsApp):**
  Set `ai.enabled = false` in **Settings -> Assistant** (returns `503 SERVICE_UNAVAILABLE` cleanly without losing open conversations).
- **Force approval on every AI WhatsApp reply/template:**
  Set `ai.requireWhatsappApproval = true` in **Settings -> Assistant**.
- **Pause all outbound WhatsApp messages system-wide:**
  Set `WHATSAPP_OUTBOUND_ENABLED=false` in `apps/api/.env` and restart the API.
- **Cap daily OpenAI spend:**
  Lower `AI_DAILY_TOKEN_BUDGET` in `apps/api/.env` (returns `429 RATE_LIMITED` once today's `promptTokens + completionTokens` in `ai_audit_logs` reaches the ceiling).
