# Rova P1 v3 — Wave C Session Conclusion (2026-04-25)

## What landed on `feat/T-P1v3-C-expert-agents`

| Ticket | Status | Notes |
|--------|--------|-------|
| C1 LangGraph state graph + foundation types | ✅ | `agents/state.py` (GoalState TypedDict + StepRecord + CopyCard), `agents/base.py` (BaseExpertAgent ABC), `agents/graph.py` (build_graph + intake/planner/executor/observer/critic/hitl_composer/learner nodes + interrupt hooks). |
| C2 Planner | ✅ | Real LLM via `rova-plan` role; 4–20 node DAG; prereq_spec validation; career/social required-key enforcement; retries on bad JSON. |
| C3 Researcher | ✅ | Filtered subset of `web_*` + `memory_*` tools; uses `create_react_agent` ReAct loop (or injected react_runner for tests); appends findings to history with sources + summary. |
| C4 Executor | ✅ | LLM-routes to a registered tool, validates args, retries 2x on transient (timeout/429/5xx), tick-budget guard with `wait_reason="replan_confirm"` at cap. |
| C5 Observer + Critic | ✅ | Observer marks plan-node done/failed/partial, tracks consecutive non-done for `discard_branch`; Critic appends new nodes (1–6) with id/dep validation, supports `replan_confirm` HITL gate. |
| C6 HITL-Composer + cards API | ✅ | Persists CopyCard to `approval_queue` with `action_type='copy_paste_card'`; `GET /api/goals/{id}/cards`, `POST .../confirm` routes mounted in FastAPI app. |
| C7 Learner + skills API | ✅ | Writes to `skill_library` with `status='generated'`, `scope='user'`, optional 1536-dim embedding; `GET /api/skills` route. Never auto-promotes. |

**Total tools registered (unchanged from B-wave): 28**
**Total expert agents: 7 (planner, researcher, executor, observer, critic, hitl_composer, learner)**

## Test status (branch tip)

- `cd rova-agent && uv run pytest -q` → **152 passed, 0 failed**
  (98 pre-existing + 51 new agent/route tests + 3 new graph integration)
- `cd app && npm run build` → exit 0
- `cd rova-agent && uv run python -c "from rova_agent.agents.graph import build_real_graph; print(bool(build_real_graph()))"` → True

## Migrations applied to hosted Supabase

| File | Applied | Re-run idempotent |
|------|---------|-------------------|
| `030_copy_paste_cards.sql` (enum value only) | ✅ | ✅ (NOTICE: enum already exists, skipping) |
| `030b_copy_paste_cards_columns.sql` (columns + CHECKs) | ✅ | ✅ |
| `031_skill_library_status_scope.sql` | ✅ | ✅ |

Verified by listing `approval_queue` columns: `card_title`, `destination_url_card`, `instructions_card`, `confirm_action_card` all present.

`scripts/db/apply-local-migrations.sh` added; idempotent for new migrations going forward (legacy 001 has pre-existing drift — out of scope for this wave; tracked in ADR-034).

## Architectural decisions ratified

- **ADR-034** (`agent-workspace/04-decisions/034-skill-library-vector-dim-and-migration-doctrine.md`):
  - Canonical embedding model = `text-embedding-3-small` (1536-dim) for skill_library + agent_memory_long.
  - Migration doctrine: append-only filenames, idempotent by construction (`IF NOT EXISTS`, `ADD VALUE IF NOT EXISTS`, `DO $$ ... duplicate_object NULL ... $$`), embedded ROLLBACK comments, no data backfills inside schema migrations, vector columns always 1536.
  - **Prisma rejected** (JS/TS-only; would create dual migration sources contradicting ADR-034).

> **Numbering note:** existing `033-github-pat-scopes.md` was already merged, so this ADR is **034** (not 033 as originally drafted in todos).

## Pre-existing failure fixed

- `INNGEST_SIGNING_KEY` validation in `tests/conftest.py` now uses 64-hex placeholder (`"0" * 64`); resolves the carry-over P0 health-endpoint failure.

## Branches NOT merged (intentional)

- `feat/T-P1v3-C-expert-agents` ← this PR awaiting review.

## What did NOT land in this session

| Wave | Status | Why |
|------|--------|-----|
| B7 Security review | Not started | Final pass deferred to after C/D/E land. |
| D Self-PR loop (Coder + skill_requested consumer + hot-reload) | Not started | Next session pickup. |
| E Backend E2E (3 real goals via API) | Not started | Requires C merged + LiteLLM live keys. |
| F2–F7 UI (intake, plan view, cards, run detail, library) | Not started | Depends on E1 API surface. |
| G Final E2E + UI-driven 3-goal verification | Not started | Last. |

## Open items / next session pickup

1. Merge this PR.
2. **Wave D — start with D1**: Inngest consumer for `skill.requested` event + `Coder(BaseExpertAgent)` scaffold. Then D2 (writes tool + pytest in sandbox), D3 (branch + commit + PR via existing B6 git tools), D4 (registry hot-reload endpoint).
3. **Wave E — fire 3 real goals through `/api/goals/intake` + `/start`**. Capture Langfuse traces. Career goal needs working OpenAI/Gemini/Anthropic key in LiteLLM proxy.
4. Update integration tests when C-wave agents are exercised end-to-end with real LLMs (mocks were the right call for this layer).
5. **Migration cleanup (legacy)**: migrations 001–029 have pre-existing drift; pass-2 work to bring them up to ADR-034 idempotency standard. Not blocking new work.
