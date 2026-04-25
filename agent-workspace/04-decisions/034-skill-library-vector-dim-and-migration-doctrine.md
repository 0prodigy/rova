# ADR-034 — `skill_library` vector dimension + migration doctrine

**Status:** Accepted (retroactive justification for migration 026/029)
**Date:** 2026-04-25
**Deciders:** Platform / agent runtime (P1 v3 session B + C)

## Context

Two issues converged during P1 v3:

1. **Vector dimension mismatch.** `agent_memory_long.embedding` was originally
   `vector(768)` (Gemini `text-embedding-004`). When B4 wired LangChain
   `OpenAIEmbeddings` with `text-embedding-3-small` (1536-dim), retrieval failed
   silently for any 768-dim row. Migration 029 widened the column to
   `vector(1536)` without an ADR or backfill plan, blocking subsequent
   sessions until the discrepancy was tracked down.

2. **Migration drift between local and Supabase hosted.** Migrations were
   edited in place after first apply, leading to "already exists" / "column
   already added" errors on rerun. Several attempts at hot-fixes (DROP +
   re-CREATE, re-numbering) made it worse.

Wave C added two more migrations — 030 (`copy_paste_card`) and 031
(`skill_library` status + scope) — and we needed both to apply cleanly to
local and hosted, without breaking 029's effects.

## Decision

### A. Vector dimension policy

- `text-embedding-3-small` (OpenAI, 1536-dim) is the **canonical embedding
  model** for `skill_library` and `agent_memory_long`. This matches what
  LiteLLM proxies as `rova-embed` (ADR-024).
- Any new embedding column ships at `vector(1536)` from day one.
- Smaller-dim models (Gemini 768, MiniLM 384) are reserved for future
  per-tenant cost optimization; they would require dedicated columns or a
  shadow table — they MUST NOT be quietly swapped behind the same column.
- Migration 029 (768 → 1536 in `agent_memory_long`) is hereby ratified.
  Existing 768-dim rows: set to NULL (no useful retrieval anyway). Backfill
  planned only if a high-traffic tenant complains; otherwise let new writes
  populate organically.

### B. Migration doctrine — "once and for all"

Concrete invariants every Rova migration MUST follow:

1. **Append-only filenames.** Once a migration `NNN_xxx.sql` has been applied
   to any environment (local OR hosted), the file is **immutable**. New
   schema work goes in a new `NNN+1` file.
2. **Idempotency by construction.**
   - `CREATE TABLE IF NOT EXISTS`
   - `ALTER TABLE … ADD COLUMN IF NOT EXISTS`
   - `CREATE INDEX IF NOT EXISTS`
   - For enum value adds (PG 9.6+): `ALTER TYPE … ADD VALUE IF NOT EXISTS`
   - For named CHECK / FK / POLICY adds: wrap in
     ```sql
     DO $$ BEGIN
       ALTER TABLE … ADD CONSTRAINT … …;
     EXCEPTION WHEN duplicate_object THEN NULL; END $$;
     ```
3. **Embedded ROLLBACK section** as a top comment block. Not executed
   automatically; serves as the documented down-migration.
4. **No data backfills inside schema migrations.** If a backfill is required,
   it ships as a separate, retryable script in `scripts/backfills/` and
   the migration only adds the column with a sane default.
5. **Vector columns:** always `vector(1536)`. If a non-default dim is required
   it must reference this ADR and explain why.
6. **Numbering monotonic + UTC date prefix** (`YYYYMMDDHHMMSS_NNN_…`). The
   numeric part is the source of truth; date prefix is for ordering only.

### C. Tooling and verification

- `scripts/db/apply-local-migrations.sh` (T-P1v3-C ad-hoc) iterates
  `supabase/migrations/*.sql` against `DATABASE_URL` using `psql -1` (single
  transaction per file) and stops on first error.
- `scripts/db/diff-hosted.sh` (planned) snapshots the hosted schema and
  greps for missing migration markers.
- We do **not** introduce Prisma. Prisma is JS/TS-only; introducing it as a
  second migration source would create exactly the drift this ADR forbids.
  `app/` Next.js routes will continue to use `@supabase/supabase-js` for
  reads/writes; the agent (Python) uses `asyncpg` + raw SQL.

## Consequences

- Any in-place edit of an applied migration is a process violation; reviewers
  reject the PR.
- The 768-dim short-term embeddings (`agent_memory_short`) are unaffected;
  only `*_long` and `skill_library` are 1536.
- New devs onboarding can reapply all migrations to a fresh database
  end-to-end without manual fixups; this is the regression bar going forward.

## References

- ADR-026 — Memory + knowledge architecture
- ADR-027 — Skill registry
- Migration 026 (`generic_engine_v2`) — original `skill_library` shape
- Migration 029 (`register_b3_web_tools` — also widened `agent_memory_long`)
- Migration 030 (`copy_paste_cards`) — Wave C6
- Migration 031 (`skill_library_status_scope`) — Wave C7
