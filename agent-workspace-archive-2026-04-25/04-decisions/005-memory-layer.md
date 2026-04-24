# ADR 005 — Agent Memory Layer: Agno PgMemory + Supabase pgvector

## Context
Agents need short-term (per-run, conversation/tool history) and long-term (cross-run, user-owned, semantic retrieval) memory. GDPR deletion must be enforceable.

## Decision
Two layers, both on Supabase:

1. **Short-term (session) = Agno `PostgresStorage` / `PostgresDb`**.
   - Table: `agno_sessions.agno_agent_sessions` (agent) + `agno_agent_sessions` with `mode="team"` variant for Teams.
   - Holds Agno's message/tool trace per `session_id` (we set `session_id = run_id`).
   - Persisted automatically at the end of every `agent.run()`.

2. **Long-term (user-scoped facts, lessons, corrections, brand voice) = our `agent_memory_long` on Supabase pgvector** + Agno's `agno_memories` for anything Agno-native.
   - Keeps the schema in `00-plan/12-data-model.md` migration `007_agent_memory.sql`.
   - pgvector HNSW index (768-dim, Gemini embedding-001).
   - Accessed both by our `tools/memory.py` (raw pgvector reads) and by Agno's Memory interface via a thin adapter, so agents can pull memory via either path.

## Consequences
- No new vendor.
- Agno's memory tables isolated in schema `agno_sessions`; our semantic memory remains in `public` under RLS.
- Writes are append-only with `deleted_at` for soft-delete; hard-delete via 30-day Inngest cron (`rova/memory.hard_delete`). GDPR "Forget me" exposed via Settings.
- Embedding cost tracked in `usage_events` (category=`embedding`).

## Interaction with Agno
- We set `auto_upgrade_schema=False` at runtime; migrations own the DDL. See research §3.3 and issue https://github.com/agno-agi/agno/issues/2548.
- `Agent(..., memory=AgnoMemoryAdapter(supabase_pgvector_store))` lets Agno pull our long-term memory into prompts via `add_memory_references=True`.

## Alternatives rejected
- **Pinecone/Weaviate** — extra vendor, extra latency.
- **Agno memory only** — couples long-term recall entirely to Agno's shape; we want raw SQL access for analytics + GDPR ops.
- **Langfuse memory** — Langfuse is trace store, not memory.

## Refs
- `agent-workspace/05-research/agno-production-patterns-2026.md` §3, §4
- https://docs.agno.com/agents/memory
- https://docs.agno.com/storage/postgres
