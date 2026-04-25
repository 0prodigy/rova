# T-P1-W1-db Progress

**Ticket:** T-P1-W1-db (generic engine v2 DB migration)
**Branch:** feat/T-P1-W1-db-generic-engine-v2
**Date:** 2026-04-25
**Status:** COMPLETE — awaiting planner sign-off on ADR-027 conflict

---

## What Changed

### New migration: `infra/supabase/migrations/026_generic_engine_v2.sql`

Tables created:
- `public.tool_registry` — hot-reloadable tool catalogue; RLS read-all-authenticated, write service-role only; 4 seed rows seeded (all `disabled_at=now()`)
- `public.skill_library` — per-user captured skill patterns; RLS own-user only; HNSW vector(1536) index
- `public.cross_user_skills` — PII-scrubbed promoted skills; RLS read-all-authenticated, write service-role only; HNSW vector(1536) index
- `public.skill_requests` — self-PR loop tracking; RLS own-user read

Columns added to `public.agent_runs`:
- `product_surface text CHECK ('career','social','generic')`
- `plan jsonb NOT NULL DEFAULT '{}'`
- `thread_id text UNIQUE` (LangGraph checkpointer key)

Enum values added to `agent_run_status`:
- `'planning'`
- `'awaiting_hitl'`

### `infra/supabase/run-migrations.sh` updated
Added migrations 023-026 to the `ALL_MIGRATIONS` array (previously stopped at 022).

### `infra/supabase/migrations/__tests__/migrations.e2e.test.sql` updated
Added 8 new tests (TEST 18-25) covering all M026 deliverables.

---

## How to Run the E2E Test

```bash
export PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH"
export SUPABASE_DB_URL="postgresql://postgres.<project-ref>:REDACTED_DB_PASSWORD@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres"
psql "$SUPABASE_DB_URL" -f infra/supabase/migrations/__tests__/migrations.e2e.test.sql
```

Expected output: all 25 tests PASS (tests 10 and 14 are pre-existing failures unrelated to M026; see Known Issues below).

To apply the migration from scratch:
```bash
export PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH"
SUPABASE_DB_URL="..." psql "$SUPABASE_DB_URL" -f infra/supabase/migrations/026_generic_engine_v2.sql --single-transaction -v ON_ERROR_STOP=1
```

---

## Schema Deviations from Brief (flagged in questions.md)

### 1. ADR-027 conflict (two-table vs single-table skill schema)
- Brief specifies: `skill_library` (per-user) + `cross_user_skills` (shared)
- ADR-027 specifies: single `skills` table with `scope` column ('user'|'shared')
- Decision: implemented brief's two-table shape. ADR-027's single-table shape will be the target in the T-P1-memory wave. These tables are structurally compatible (can be unified in a future migration). Planner sign-off requested via questions.md.

### 2. Vector dimension mismatch
- Brief specifies: `vector(1536)` for skill embeddings
- Existing memory tables use: `vector(768)` (Gemini embedding-001)
- Decision: implemented `vector(1536)` per brief. Skill retrieval must use a 1536-dim embedding model (e.g. text-embedding-3-small). Planner flagged.

### 3. FK reference convention
- Brief uses `references auth.users(id)`
- Project convention: all user FKs reference `public.profiles(id)` (matches migrations 005-025)
- Decision: used `profiles(id)` per project convention. Not a semantic change.

### 4. `goal_runs_v2` vs extending `agent_runs`
- Brief gave implementer choice; chose to extend `agent_runs` (brief allows this)
- Rationale: creating `goal_runs_v2` would fork durable state surface and orphan migrations 019+023's indexes and enum values

---

## Known Limitations

- `tool_registry` seed rows have `disabled_at=now()` — implementation paths are provisional Python module paths that don't exist yet. The tool dispatcher must check `disabled_at IS NULL` before loading.
- Pre-existing test failures in the test suite (tests 10 and 14) are unrelated to M026:
  - Test 10: `record[]` PL/pgSQL syntax error — pre-existing, was never fixed
  - Test 14: checks for `profiles.zernio_api_key` which was intentionally dropped by migration 024 (ADR-021 Zernio removal)
- `cross_user_skills` has no write policy for service role — this is correct (service role bypasses RLS). INSERT/UPDATE from the promotion pipeline must use the service role key.
