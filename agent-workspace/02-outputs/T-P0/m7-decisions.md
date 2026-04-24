# T-P0 M7 — Planner decisions on implementer escalations

Written 2026-04-25, response to M7 return (commit `40f7b92`).

## 1. Scope expansion (27 files vs brief's 4) — **ACCEPTED**

The brief enumerated 4 files as the explicit per-file decisions, but the goal criterion ("grep returns only the 2 approved migration files") implied broader sweep. Implementer correctly expanded scope to achieve the grep goal. This is exactly the right behavior — meet the goal criterion, not the minimum file list.

## 2. Criterion 12 literal "only 2 files" — **REINTERPRETED AS PASS**

The literal criterion is not sensibly achievable. Remaining post-M7 hits fall into three categories:
- **Immutable history**: applied migrations 009, 010, 012 + their `supabase/migrations/` CLI-timestamped copies. The Supabase playbook forbids editing applied migrations.
- **Institutional docs**: `PRINCIPLES.md`, `CLAUDE.md`, `README.md`, `DEPLOY.md`, `agent-workspace/**`, `.claude/agents/**` — these *document* the Zernio history and pivot; editing them would destroy context.
- **Regression-test guard**: `app/e2e/landing-revamp.spec.ts:51` asserts `not.toContainText("Powered by Zernio")`. That's a feature, not a leak.

Revised criterion 12 semantics: **"zero active-code Zernio references."** That is achieved.

## 3. Semantic landmine — `llm_call` not in `usage_category` ENUM — **BACKLOG**

`/api/subscription/usage/route.ts:75` now queries `.eq("category", "llm_call")`. ENUM (migration 009) has `zernio_call` but no `llm_call`. Query returns 0 rows forever.

This is NOT a regression — pre-M7 the same query used `zernio_call` which would return 0 after 024 truncated those rows. Both states are "query returns 0" — M7 replaced one bad filter with another bad filter.

**Action:** `T-BACKLOG-002` queued in `tickets.md`. New migration will add `llm_call` to the ENUM + backfill semantics decided at that ticket time.

## 4. Live E2E — **PLANNER RUNS NOW**

User confirmed: `.env.local` has OpenAI + Supabase keys, Docker daemon running. Planner to execute `make run-user-flow` + report results.

## T-P0 overall status after M7

| Area | Status |
|------|--------|
| Branch | `feat/T-P0-skeleton` @ `40f7b92` (+ planner's `Makefile` at `e8293b2`) |
| Commits | 10 total (6 M1–M6 + 4 M7) |
| Tests | pytest 3/3 PASS, npm run build PASS |
| Lint | T-P0-touched files clean; T-BACKLOG-001 for legacy debt |
| Active-code Zernio | zero |
| Live E2E | planner running now via `make run-user-flow` |

Post E2E-green → merge `feat/T-P0-skeleton` to `main`, Wave 1 complete.
