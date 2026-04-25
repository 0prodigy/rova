# Done Criteria — T-P1-W1-db (Migration 026)

| # | Criterion | Status | Notes |
|---|-----------|--------|-------|
| 1 | New migration file `026_generic_engine_v2.sql` created | PASS | `infra/supabase/migrations/026_generic_engine_v2.sql` |
| 2 | Migration applies cleanly to local AND hosted Supabase | PASS | Applied to hosted Supabase (<project-ref>); applied to local via `supabase db reset` (26 migrations applied, 026 last, no errors) |
| 3 | `tool_registry` table exists with all columns | PASS | All 14 columns including `auth_keys text[]`, `disabled_at`, `created_by_skill_id` |
| 4 | `skill_library` table exists with all columns | PASS | All columns including `embedding vector(1536)`, `required_tools text[]` |
| 5 | `cross_user_skills` table exists with all columns | PASS | All columns including `embedding vector(1536)`, `adoption_count` |
| 6 | `skill_requests` table exists with all columns | PASS | All columns including `proposed_signature jsonb`, status check constraint |
| 7 | `goal_runs_v2` fields added to `agent_runs` | PASS | `product_surface`, `plan`, `thread_id` added; `planning` + `awaiting_hitl` enum values added |
| 8 | RLS enabled on all new tables | PASS | Verified via pg_class.relrowsecurity; all 4 tables = true |
| 9 | RLS policy: `tool_registry` read-all-authenticated | PASS | `tool_registry_read_authenticated` SELECT policy on authenticated role |
| 10 | RLS policy: `skill_library` own-user only | PASS | `skill_library_user_isolation` FOR ALL using auth.uid() = user_id |
| 11 | RLS policy: `cross_user_skills` read-all-authenticated | PASS | `cross_user_skills_read_authenticated` SELECT policy |
| 12 | RLS policy: `skill_requests` own-user read | PASS | `skill_requests_user_read` SELECT policy |
| 13 | HNSW index on `skill_library.embedding` | PASS | `idx_skill_library_hnsw` USING hnsw (embedding vector_cosine_ops) WITH (m=16, ef_construction=64) |
| 14 | HNSW index on `cross_user_skills.embedding` | PASS | `idx_cross_skills_hnsw` USING hnsw (embedding vector_cosine_ops) WITH (m=16, ef_construction=64) |
| 15 | Seed data: 4 tool_registry rows | PASS | web_search, bash_exec, file_read, ask_user — all disabled_at=now() |
| 16 | No regression in existing migrations | PASS | 023-025 also applied cleanly; existing tables unaffected |
| 17 | E2E test added (tests 18-25 in test suite) | PASS | All 8 new tests PASS on both hosted (<project-ref>) and local Supabase; test 14 stale zernio_api_key assertion also fixed |
| 18 | `run-migrations.sh` updated to include 023-026 | PASS | 4 new entries added to ALL_MIGRATIONS array |
| 19 | ADR conflicts documented and flagged | PASS | `questions.md` written with ADR-027 and vector-dim conflicts |

## Pre-existing test failures (NOT caused by M026)

| Test | Failure | Root cause | Status |
|------|---------|-----------|--------|
| Test 10 | `record[]` PL/pgSQL syntax error | Pre-existing bug in original test author's code; PL/pgSQL does not support record[] as a variable type | Unfixed (not M026's problem; requires rewrite of entire TEST 10 block) |
| Test 14 | `profiles.zernio_api_key` missing | Stale assertion from migration 024 which dropped the column per ADR-021 | FIXED in commit 7575a04 — removed `zernio_api_key` from array, count updated from 6 to 5 |
