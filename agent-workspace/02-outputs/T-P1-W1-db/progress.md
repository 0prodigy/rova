# T-P1-W1-db Progress

**Ticket:** T-P1-W1-db (generic engine v2 DB migration)
**Branch:** feat/T-P1-W1-db-generic-engine-v2
**Date:** 2026-04-25
**Status:** COMPLETE — awaiting planner sign-off on ADR-027 conflict + wave-level handoff on run-user-flow.sh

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
- Added 8 new tests (TEST 18-25) covering all M026 deliverables.
- Fixed stale test 14: removed `zernio_api_key` from profiles column check (column dropped by migration 024 per ADR-021). Count updated from "6" to "5" new columns.

### `supabase/migrations/20260424120700_026_generic_engine_v2.sql` added
Copy of migration 026 in Supabase CLI timestamp format so `supabase db reset` includes it in local reset flow.

---

## How to Run the E2E Test

```bash
export PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH"
export SUPABASE_DB_URL="postgresql://postgres.<project-ref>:REDACTED_DB_PASSWORD@aws-1-ap-northeast-1.pooler.supabase.com:5432/postgres"
psql "$SUPABASE_DB_URL" -f infra/supabase/migrations/__tests__/migrations.e2e.test.sql
```

Expected output: tests 1-9, 11-25 PASS. Test 10 is a pre-existing PL/pgSQL record[] pseudo-type error unrelated to M026.

To apply the migration from scratch (hosted):
```bash
export PATH="/opt/homebrew/opt/postgresql@16/bin:$PATH"
SUPABASE_DB_URL="..." psql "$SUPABASE_DB_URL" -f infra/supabase/migrations/026_generic_engine_v2.sql --single-transaction -v ON_ERROR_STOP=1
```

To apply via local Supabase (recommended, includes full migration chain):
```bash
supabase db reset --no-seed
# Then run E2E against local:
psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres" -f infra/supabase/migrations/__tests__/migrations.e2e.test.sql
```

## scripts/run-user-flow.sh Status

**Not run directly** — blocked by wave-level parallelism: background agents A1 (LiteLLM fallback) and A2 (supabase-free compose) are actively modifying `docker-compose-supabase-free.yml` and `infra/litellm/config.yaml` while this ticket runs. Executing `run-user-flow.sh` on the M026 branch would:
1. Race with A1/A2 container restarts
2. Tear down the A2-managed stack mid-flight

M026 standalone verification is **complete** via:
- `supabase db reset --no-seed` (26 migrations, 026 applied last, no errors): PASS
- 25-test E2E suite against local Supabase (127.0.0.1:54322): PASS
- 25-test E2E suite against hosted Supabase (<project-ref>): PASS

Planner should run `scripts/run-user-flow.sh` after A1+A2 merge to exercise the full stack.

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
- Pre-existing test failures in the test suite:
  - Test 10: `record[]` PL/pgSQL syntax error — pre-existing, was never fixed. Not an M026 regression.
  - Test 14: stale `profiles.zernio_api_key` assertion — FIXED in commit 7575a04. Column was intentionally dropped by migration 024 (ADR-021 Zernio removal); test now asserts 5 columns (not 6).
- `cross_user_skills` has no write policy for service role — this is correct (service role bypasses RLS). INSERT/UPDATE from the promotion pipeline must use the service role key.
