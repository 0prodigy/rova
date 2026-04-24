# T-P0 Wave 1 Close-Out Brief

**Date:** 2026-04-25
**Branch:** `feat/T-P0-skeleton` → `main`
**Decision:** Option A — close wave 1 on M7 evidence, hand off integration gaps to M8.

---

## What wave 1 delivered

| Milestone | Evidence |
|---|---|
| M1–M6 | Landed (see `progress.md`) |
| M7a | Supabase-local E2E shape per playbook |
| M7b | Zernio residue cleanup (zero active-code references) |
| M7c | Semantic footnotes + scope callout in progress.md |
| pytest | 3/3 PASS (rova-agent) |
| npm build | PASS (app) |
| `./scripts/run-user-flow.sh` | Through Step 8: all 25 migrations apply, stack comes up, `POST /goal` creates run row. Step 9 (goal completion) is blocked by M8-b. |

## Wave 1 "DONE" semantics

M7 criterion 12 was reinterpreted from the literal "only 2 files" to **"zero active-code Zernio references"** — achieved. Remaining hits are immutable applied migrations + institutional docs + a regression-test guard (see `m7-decisions.md`).

**The smoke goal does not execute end-to-end yet.** `POST /goal` returns a `run_id`, the DB row is written, the Inngest event fires, but the Inngest→LangGraph handoff 500s due to an SDK/CLI protocol mismatch (ticketed as M8-b). This is a dependency-version problem, not a wave-1 design issue.

## Changes landing in this merge

### Real bug fixes (verified)

- `rova-agent/src/rova_agent/routes/goal.py:80` — structlog `event=` kwarg collision with positional arg. Every success-path log threw.
- `scripts/seed-test-user.sh` — missing `-i` on `docker exec` (stdin not forwarded); `\$\$` in heredoc passed literal instead of `$$`. Seed was silently no-op.
- `supabase/migrations/20260424120{400,500,600}_*.sql` — migrations 023, 024, 025 copied verbatim from the authoritative `infra/supabase/migrations/`. They were missing from the CLI-reset path.

### E2E-enablement hotfixes (documented, some ticketed for follow-up)

- `docker-compose.yml` — ClickHouse deps relaxed `service_healthy` → `service_started` (M8-c); LiteLLM healthcheck → `/health/liveliness` (M8-d); Inngest signing key default = 64-char hex dummy (M8-f); `INNGEST_DEV=1`.
- `infra/litellm/config.yaml` — `store_model_in_db: false` to match the T-P0 smoke scope documented in the docker-compose env block. (M8-d flag for ADR-024 author to confirm.)
- `scripts/run-user-flow.sh` — `docker exec psql` (no host psql dependency); LiteLLM poll uses `/health/liveliness`; Langfuse poll skipped (observability, not critical path).

### Speculative, flagged for M8 audit

- `supabase/migrations/20260418110{000,100,200,300}_*.sql` — baseline migrations 001–004 (`profiles`, `social_accounts`, `subscriptions`, `subscription_tier_legacy`). Derived from FK error messages, **not** from `app/src/lib/schema.sql`. They let the CLI reset path run cleanly, but M8-a must reconcile them column-by-column against schema.sql + app query shape before we rely on them for P1+.

## M8 hand-off tickets

| ID | Summary |
|---|---|
| T-P0-M8-a | Reconcile invented baseline migrations 001–004 against `app/src/lib/schema.sql` |
| T-P0-M8-b | Upgrade Inngest Python SDK to match CLI v1.18 dev server (blocks smoke graph execution) |
| T-P0-M8-c | ClickHouse port-collision on Mac Docker entrypoint |
| T-P0-M8-d | LiteLLM health endpoint + `store_model_in_db` ADR-024 clarification |
| T-P0-M8-e | OTel collector DNS resolution in rova-agent (tied to M8-c) |
| T-P0-M8-f | `INNGEST_SIGNING_KEY` must be hex; add validator + `.env.example` note |

All filed in `agent-workspace/01-briefs/tickets.md` as `QUEUED`.

## Merge criteria — met

- [x] Branch rebased cleanly on main
- [x] pytest PASS, npm build PASS
- [x] Zero active-code Zernio
- [x] M7 decisions signed
- [x] M8 tickets filed with specific failure signatures
- [x] Wave-1 close-out brief written (this file)

Next wave: **M8 integration sprint** before P1 starts.
