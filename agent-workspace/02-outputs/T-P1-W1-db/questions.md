# T-P1-W1-db: Blocker Questions Before Migration

**Ticket:** T-P1-W1-db (generic engine v2 DB migration)
**Date:** 2026-04-25
**Status:** BLOCKED — planner sign-off needed on 3 issues before any migration file is written.

---

## Q1 — ADR-027 conflict: two-table skill schema vs single-table design [BLOCKER]

**Brief asks for:** `skill_library` (per-user) + `cross_user_skills` (promoted, cross-user) as two separate tables.

**ADR-027 (ACCEPTED) specifies:** A single `skills` table with `scope` column (`user` | `shared`) and `status` column (`generated` | `reviewed` | `promoted` | `deprecated`). ADR-027 explicitly states: "`shared_skills` from ADR-026 is this `skills` table with `scope='shared'`. Single table."

ADR-027 also mandates a `skill_runs` execution-log table and columns the brief omits: `risk_class`, `auto_promote`, `storage_path`, `slug`.

**Impact:** These are incompatible shapes. Implementing the brief's two-table design silently overrides a locked ADR, which is a hard rule violation.

**Options for planner:**

a) **Follow ADR-027 (preferred):** Implement `skills` (single table with `scope`/`status`) + `skill_runs` as specified in ADR-027. The brief's `skill_library`/`cross_user_skills` distinction maps to `scope='user'`/`scope='shared'` with `status='promoted'`.

b) **Amend ADR-027:** Formally update ADR-027 to adopt the two-table design from the brief. Requires written justification.

**Planner decision needed:** Which option?

---

## Q2 — Vector dimension: 1536 vs 768 [BLOCKER]

**Brief asks for:** `vector(1536)` on skill embedding columns (1536 = OpenAI text-embedding-3-small dimension).

**Existing schema:** Migration 007 uses `vector(768)` throughout (Gemini embedding-001). ADR-027 also specifies `vector(768)`.

These are not compatible — a `skills.search()` query using 768-dim embeddings cannot match against `vector(1536)` columns.

**Options for planner:**

a) Use `vector(768)` to match all existing tables and the LiteLLM proxy embedding model already in use.

b) Use `vector(1536)` and also migrate the existing memory tables to 1536 (large scope change).

c) Use `vector(1536)` for skill embeddings only, with the understanding that skill search runs against a different embedding model than memory search (requires two embedding models in the runtime).

**Planner decision needed:** Which embedding dimension and model for skill embeddings?

---

## Q3 — `goal_runs_v2` vs extending `agent_runs` [CLARIFICATION NEEDED]

**Brief says:** "Inspect existing `agent_runs` schema first; if it can be reused, just add columns. Otherwise create `goal_runs_v2`."

**Findings after inspection:** After migrations 005, 019, 023, `agent_runs` already has:
- `goal` (text), `goal_type` (enum), `status` (`agent_run_status`), `state_json`, `platform`, `langfuse_trace_id`, `current_node_id`, `prereq_spec`, `goal_metric`, `wait_reason`, `next_tick_at`, `created_at`, `updated_at`

Columns still missing from `agent_runs` that the brief requires:
- `product_surface` text — new, can be added
- `plan` jsonb — new, can be added (DAG of subgoals)
- `thread_id` text — new, can be added (LangGraph checkpointer key, distinct from `agno_session_id`)
- `goal_text` — already exists as `goal` column

**The status enum conflict:** Brief's `goal_runs_v2.status` includes `'planning'` and `'awaiting_hitl'` which don't exist in `agent_run_status` enum (current values: `'running'`, `'waiting_approval'`, `'paused'`, `'complete'`, `'error'`, `'cancelled'`).

**Recommendation:** Extend `agent_runs` (add 3 columns + add 2 enum values). Creating `goal_runs_v2` forks the durable state surface and orphans migrations 019+023's wiring and indexes. The new columns are backward-compatible.

**Also:** Brief uses `user_id uuid references auth.users(id)` but every existing migration uses `profiles(id)`. Should use `profiles(id)` to match the project convention.

**Planner decision needed:** Confirm "extend `agent_runs`" approach, and confirm `profiles(id)` for all FK references (or override).

---

## Proposed resolution (implementer recommendation)

If planner approves, proceed with:

1. **Option Q1-a:** Single `skills` table per ADR-027 + `skill_runs` log table.
2. **Option Q2-a:** `vector(768)` matching existing stack.
3. **Option Q3:** Extend `agent_runs` with `product_surface`, `plan`, `thread_id`; add `planning` + `awaiting_hitl` enum values to `agent_run_status`.
4. All FK references use `profiles(id)`.
5. Seed `tool_registry` rows with `disabled_at = now()` so hot-reload doesn't attempt to import placeholder paths.

Awaiting planner sign-off to proceed.
