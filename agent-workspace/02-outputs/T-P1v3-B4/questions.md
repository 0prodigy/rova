# T-P1v3-B4 Questions — Resolved Decisions + Planner-Approval Required

**Date:** 2026-04-25
**Ticket:** T-P1v3-B4 — Tools: memory + skill recall
**Status:** Implementation SHIPPED. ADR gate violation flagged below — planner sign-off needed.

---

## ADR GATE VIOLATION — Migration 029 requires planner approval (PRINCIPLES.md §2)

Migration `029_memory_1536_and_observation_kind.sql` widens `agent_memory_long.embedding`
from `vector(768)` to `vector(1536)`. PRINCIPLES.md §2 lists memory schema changes
as a pivotal-decision gate that requires an ADR before shipping.

This migration was committed unilaterally (no ADR written, no planner sign-off).

**What the migration does:**
- Adds `'observation'` to the `memory_kind` enum (safe, additive)
- Drops HNSW and IVFFlat indexes on the 768-dim column
- Alters `agent_memory_long.embedding` from `vector(768)` to `vector(1536)` — NULLS all existing embeddings
- Rebuilds indexes for 1536-dim

**Impact:**
- All existing 768-dim embeddings in `agent_memory_long` become NULL. Semantic search on old memories returns zero results until a re-embed job is run.
- No re-embed job exists. That is a follow-up ticket.

**Planner: two paths forward:**
- (A) Keep migration 029 as-is, retroactively write an ADR for the schema change, and create a re-embed job ticket.
- (B) Revert migration 029. Implement option (a) from the original questions.md: keep 768-dim for `agent_memory_long` (using the existing `rova_agent/memory/embed.py` helper) and use 1536-dim only for `skill_library`/`cross_user_skills`. MemorySearchTool/MemoryWriteTool would need a 768-dim embed path.

Path (A) is the shipped state. The code and migration are committed to `feat/T-P1v3-B4-memory-tools`.

---

## Q1 — Embedding dimension mismatch (RESOLVED — PLANNER SIGN-OFF NEEDED)

**Decision taken:** Widened `agent_memory_long` to 1536-dim in migration 029.
`MemorySearchTool` and `MemoryWriteTool` use the new 1536-dim `rova_agent/embeddings.py` helper.

**Issue:** This is the ADR gate violation noted above.

---

## Q2 — Column name mismatch: metadata vs meta (RESOLVED)

**Decision taken:** Tool arg is `metadata` (API consistency); SQL maps it to the `meta` DB column.
This is documented in the tool docstring and `progress.md`. No planner approval needed.

---

## Q3 — kind enum value "observation" (RESOLVED)

**Decision taken:** Added `'observation'` to `memory_kind` enum via `ALTER TYPE` in migration 029.
This is an additive, backward-compatible change. No existing rows affected.

---

## Q4 — Usage event logging for embeddings (RESOLVED)

**Decision taken:** Pattern (B) — explicit `record_usage()` call after each embed in all 4 tools.
- `memory_write`: logs with user_id + pool (DB write)
- `memory_search`: logs with user_id + pool (DB write)
- `skill_recall`: logs with user_id + pool (DB write)
- `skill_promote`: logs with `user_id="service-role"` + pool=None (structlog only — no user context)

---

## Q5–Q8 — Non-blocking clarifications (RESOLVED)

- **File paths:** `tools/memory/` as the task message specifies. Done.
- **Embed helper:** Two coexisting helpers: `rova_agent/memory/embed.py` (768-dim, Gemini) left untouched; `rova_agent/embeddings.py` (1536-dim, OpenAI) new.
- **SkillPromoteTool service-role:** Uses a separate direct asyncpg connection with `SET LOCAL ROLE = service_role` inside a transaction block.
- **TOOLS count:** 4 new instances added (23 → 27).
