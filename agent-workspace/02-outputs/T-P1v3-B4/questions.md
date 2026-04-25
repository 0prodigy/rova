# T-P1v3-B4 Questions — Blocking Before Code

**Date:** 2026-04-25  
**Ticket:** T-P1v3-B4 — Tools: memory + skill recall  
**Status:** BLOCKED pending planner answer on 4 questions below

---

## Blocking Question 1 — Embedding dimension mismatch in agent_memory_long

**Facts:**
- Migration 007 declares `agent_memory_long.embedding vector(768)` (Gemini text-embedding-004)
- The task brief says to use `OpenAIEmbeddings(model="text-embedding-3-small")` which produces **1536-dim** vectors
- Migration 026's own conflict note (lines 26-27) explicitly flags: "Brief specifies vector(1536) for skill embeddings; existing memory tables use vector(768). Skill retrieval must use a separate embedding pass with a 1536-dim model."
- `skill_library` and `cross_user_skills` are correctly `vector(1536)` and can use OpenAI embeddings fine
- **Inserting a 1536-dim vector into `agent_memory_long.embedding vector(768)` will fail at the DB level**

**Candidate resolutions:**
- (a) **Two embedding helpers** — keep 768-dim Gemini (`rova_agent/memory/embed.py`) for `agent_memory_long`, use new 1536-dim OpenAI (`rova_agent/embeddings.py`) only for `skill_library` / `cross_user_skills`. `MemorySearchTool` + `MemoryWriteTool` use the 768-dim helper. `SkillRecallTool` + `SkillPromoteTool` use the 1536-dim helper.
- (b) **Widen agent_memory_long to vector(1536)** — new migration drops and recreates the embedding column (or USING cast). Drops all existing embeddings.
- (c) **Different table** — task brief actually intends a future `user_memory_long` table not yet created. We'd need a new migration.
- (d) **Defer MemorySearchTool + MemoryWriteTool** to a later ticket; B4 only ships SkillRecallTool + SkillPromoteTool (which use 1536-dim tables correctly).

**Planner: pick one.** Resolution (a) is safest — it touches zero existing data and zero migrations.

---

## Blocking Question 2 — Column name mismatch: metadata vs meta

**Facts:**
- The task brief's SQL examples reference a `metadata` column: `SELECT content, metadata, 1 - (embedding <=> $1::vector) AS similarity FROM agent_memory_long`
- Migration 007 names the column `meta` (line 62: `meta jsonb NOT NULL DEFAULT '{}'`)
- The brief's `MemoryWriteTool` takes `metadata: dict` as the arg name, and the tool is supposed to write it to the DB

**Resolution needed:** confirm the tool should map `metadata` (arg) → `meta` (DB column). This is a straightforward rename in the SQL but needs to be explicit so no future reader is confused.

---

## Blocking Question 3 — kind enum value "observation" not in migration 007

**Facts:**
- The task brief defines `MemoryWriteTool` with `kind: str = "observation"` as default
- Migration 007 (line 19-28) defines `memory_kind` enum with only: `brand_voice`, `correction`, `lesson`, `outcome`, `preference`, `fact`
- `'observation'` is not a member of this enum. INSERT will fail with `invalid input value for enum memory_kind`

**Candidate resolutions:**
- (a) **Change default** — map `kind="observation"` to `kind="fact"` at the tool layer (most conservative)
- (b) **Extend enum** — add `'observation'` to the `memory_kind` enum in a new migration
- (c) **Use text column** — change the `kind` field in the DB to `text` (migration required, loses enum safety)

**Planner: pick one.** Resolution (b) is cleanest. Migration 027 can simply `ALTER TYPE memory_kind ADD VALUE IF NOT EXISTS 'observation'`.

---

## Blocking Question 4 — Usage event logging for embeddings

**Facts:**
- `P1-tickets-v3.md` done-criterion: "Embedding cost logged in `usage_events` with `role=rova-classify`"
- `OpenAIEmbeddings` called directly hits OpenAI, bypassing LiteLLM proxy. No usage event is produced automatically.
- Two paths are available:
  - (A) Route `OpenAIEmbeddings` through LiteLLM by setting `base_url=LITELLM_BASE_URL/v1` and `api_key=LITELLM_MASTER_KEY`. LiteLLM logs the call to Langfuse automatically. But `usage_events` (our Postgres table in migration 009) won't be written unless we also call `record_usage` after.
  - (B) After each embed call, call `rova_agent.observability.cost.record_usage(...)` explicitly, same as the existing 768-dim helper in `memory/embed.py` does.

**Planner: pick one.** Recommend (B) — it's consistent with existing pattern in `memory/embed.py` lines 107-122.

---

## Non-Blocking Clarifications (same round for efficiency)

**Q5 — File paths:** `P1-tickets-v3.md` brief puts files at `tools/registry/memory_search.py`; the task message puts them at `tools/memory/search.py`. The `tools/memory/` directory already exists (currently empty `__init__` only). Which wins? **Recommendation:** use `tools/memory/` as the task message specifies (directory already exists).

**Q6 — Existing 768-dim embed helper:** `rova_agent/memory/embed.py` already exists with LRU cache + cost logging. Should the new `rova_agent/embeddings.py` wrap or replace it for agent_memory_long usage? Or just coexist (two separate embed helpers for two separate table dimensions)?

**Q7 — SkillPromoteTool service-role connection:** `cross_user_skills` has RLS with write-only-by-service-role. The tool currently uses the regular asyncpg pool (which is bound to the user's Supabase session). Should `SkillPromoteTool` use `SUPABASE_SERVICE_ROLE_KEY` for its DB write? **Recommendation:** yes — use a separate service-role asyncpg connection for the promote operation.

**Q8 — TOOLS count:** Current `TOOLS` list has 20+ items (counting `get_file_tools()` expansion and `get_web_tools()` expansion which yield 7 playwright tools). The task says "+4". Confirm the 4 new tool instances are: `MemorySearchTool()`, `MemoryWriteTool()`, `SkillRecallTool()`, `SkillPromoteTool()`.
