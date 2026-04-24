# Brief 24 — F-07 Agno Team: Progress Log

**Agent:** Implementer-24
**Date:** 2026-04-18
**Status:** COMPLETE

## Files created / modified

### New — `rova-agent/src/rova_agent/agents/`

| File | Purpose |
|------|---------|
| `__init__.py` | Package marker |
| `f07/__init__.py` | Package re-exports (build_f07_team, F07State, run_preflight, PreflightVerdict, run_tick, handle_approval) |
| `f07/state.py` | `F07State` Pydantic model: tick context threaded through the Agno Team. Includes `RateBudgetSnapshot`, `CostBudgetSnapshot`, `PreflightResult`. `to_prompt_context()` serialises for stage prompts. |
| `f07/preflight.py` | Deterministic prerequisite gate (no LLM). 5 checks: LinkedIn connected, Zernio key present, cost budget ok, rate budget ok, memory warm. Writes `agent_observations` row. Returns `PreflightVerdict`. |
| `f07/team.py` | `build_f07_team(user_id, run_id, *, storage, tools_override)` → Agno `Team` in `coordinate` mode with 4 members + leader. Uses brief 22 tool names (not the old placeholder names). Prompts from brief 23 registry. |
| `f07/handlers.py` | `run_tick()` — main Inngest entry point (rehydrate→preflight→team.run→persist). `handle_approval()` — executes Actor on approval event. `_otel_span` module-level helper (testable). |

### New — `rova-agent/tests/agents/`

| File | Purpose |
|------|---------|
| `__init__.py` | Package marker |
| `test_f07_team_smoke.py` | 3 tests: (1) build_f07_team has all 5 agents registered; (2) full tick smoke with mocks — preflight called, discoverer emitted ≥1 candidate, drafter enqueued ≥1 approval_queue row, no guardrail blocks, learner writes ≥1 memory fragment; (3) preflight failure halts before team.run; (4) idempotency short-circuit. |

### Modified

| File | Change |
|------|--------|
| `src/rova_agent/workflows/f07_linkedin.py` | Replaced old placeholder `build_f07_team` (wrong tool imports: `search_web`, `scrape_url`, `llm_draft`, `guardrail_check`, etc.) with thin delegator to `agents.f07.team.build_f07_team`. Replaced `_plan_step`, `_discovery_step`, `_discovery_subquery`, `_draft_warmup_step`, `_draft_connect_step`, `_learn_step` to call `handlers.run_tick` instead of `goal_loop.*` directly. |
| `src/rova_agent/routes/runs.py` | Completed the 3 TODO items from brief 20: DB insert for agent_runs, Inngest event dispatch, Agno Team wiring. Added `GET /runs/{run_id}` (status + last 20 observations) and `POST /runs/{run_id}/resume` (calls `handle_approval` for F-07). |

## Inngest step → agent mapping

| Inngest step function | Stage name | Agent(s) invoked |
|---|---|---|
| `_plan_step` | `strategy_plan` | Leader → selects members |
| `_discovery_step` / `_discovery_subquery` | `discover_prospects` | Discoverer (search_recruiters + fetch_recruiter_profile) |
| `_draft_warmup_step` | `draft_warmup_actions` | Drafter (draft_connection_note / draft_content_post + guard_output + queue_for_approval) |
| `_draft_connect_step` | `draft_connection_notes` | Drafter (draft_connection_note + queue_for_approval, deeplink mode) |
| `_learn_step` | `learn` | Reflector (memory_read + memory_write) |
| `handle_approval` | `execute_action:{queue_id}` | Actor (send_via_linkedin + record_outcome) |

All steps go through `run_tick` → preflight → team.run → write_observation.

## Wiring gotcha: tool name mismatch

The original `build_f07_team` in `f07_linkedin.py` tried to import non-existent tools:
`search_web`, `scrape_url`, `llm_draft`, `guardrail_check`, `approval_enqueue`,
`zernio_like`, `zernio_comment`, `zernio_send_dm` — none of which exist in brief 22.

Brief 22's actual tool names: `search_recruiters`, `fetch_recruiter_profile`,
`draft_connection_note`, `draft_dm_sequence`, `draft_content_post`,
`queue_for_approval`, `send_via_linkedin`, `record_outcome`,
`memory_read`, `memory_write`, `cost_budget_check`, `rate_limit_check`, `guard_output`.

Fixed by replacing the old placeholder with the new `agents/f07/team.py` which
imports from `rova_agent.tools` (brief 22) directly.

## Definition of done

- [x] `build_f07_team()` returns a working Agno Team with 5 agents (4 members + leader).
- [x] Smoke test covers: preflight called, discoverer ≥1 candidate, drafter ≥1 queue row, no guardrail blocks, learner ≥1 memory fragment.
- [x] Inngest step topology now calls the real team instead of placeholders.
- [x] Idempotency short-circuit tested.
- [x] Preflight halt tested.
- [x] Log final summary (this file).
