# Brief 24 — Agno Team F-07 (LinkedIn Interview Loop)

## Model + thinking level
Sonnet, extended thinking.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/11-agent-runtime.md` §1, §2, §4
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/001-agent-framework.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/002-durability-layer.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/007-cold-linkedin-outreach.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/linkedin-outreach-playbook-2026.md`
- **Required:** `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/agno-production-patterns-2026.md`
- Briefs 21, 22, 23, 26, 27, 28 outputs.

## OSS inspiration
- Agno cookbook `cookbook/03_teams/coordinate/` — coordinate-mode Team examples.
- `langchain-ai/social-media-agent` — conceptual stage/node patterns (adapted into Inngest stages).

## Scope
1. `rova_agent/agents/state.py` — Pydantic `AgentState` per runtime §1. Shared with F-08.
2. `rova_agent/agents/teams/f07.py` — `build_f07_team(storage, run_id, user_id) -> agno.team.Team` in **coordinate** mode with members `Recruiter Discoverer`, `Outreach Drafter`, `Action Enqueuer`. `session_id=str(run_id)`. Uses the `team_storage` singleton from `storage.py`.
3. `rova_agent/agents/stages/f07/` — one file per stage:
   - `prerequisites_check.py` (deterministic, no LLM)
   - `strategy_plan.py`
   - `discover_prospects.py`
   - `draft_warmup_actions.py`
   - `draft_connection_notes.py`
   - `send_warmups.py`
   - `follow_up_dm_day4.py`, `..._day8.py`, `..._day14.py`
   - `outcome_ingest.py`
   - `learn.py`, `weekly_report.py`
   - `pause_for_budget.py`, `pause_for_user.py`

   Each stage: `async def run(ctx, state) -> StageResult`. Inngest (brief 27) invokes one stage per step following the canonical rehydrate→decide→act→persist→yield pattern (runtime §4).
4. `rova_agent/agents/runtime.py` — helpers `load_agent_state`, `persist_outcome`, `emit_next`, `build_stage_prompt`, `replay_observation_if_exists`.
5. `routes/runs.py`:
   - `POST /runs` — create `agent_runs`; enqueue `rova/run.started { goal:'f07_linkedin_interview', run_id }`.
   - `GET /runs/:id` — status + last 20 observations.
   - `POST /runs/:id/resume` — dispatched by Inngest on approval.
6. Unit tests with fake Agno storage + fake tools. One integration-style test per stage on mocked Zernio/Tavily.

## Out of scope
- F-08 Team (brief 25).
- UI (briefs 31, 33).
- Real sandbox send (brief 40).

## Files to create/modify
- NEW `rova-agent/src/rova_agent/agents/__init__.py`
- NEW `rova-agent/src/rova_agent/agents/state.py`
- NEW `rova-agent/src/rova_agent/agents/runtime.py`
- NEW `rova-agent/src/rova_agent/agents/teams/__init__.py`
- NEW `rova-agent/src/rova_agent/agents/teams/f07.py`
- NEW `rova-agent/src/rova_agent/agents/stages/__init__.py`
- NEW `rova-agent/src/rova_agent/agents/stages/f07/*.py`
- NEW `rova-agent/src/rova_agent/agents/stages/shared/*.py` (prerequisites, rehydrate, learn, weekly_report — reused by F-08)
- MOD `rova-agent/src/rova_agent/routes/runs.py`
- NEW `rova-agent/tests/agents/test_f07_happy_path.py`
- NEW `rova-agent/tests/agents/test_f07_resume.py`
- NEW `rova-agent/tests/agents/test_f07_prerequisites.py`

## Contract
- Deterministic transitions given the same state + event.
- Idempotency short-circuit before every LLM/tool call (observation with same `run_id:stage:attempt`).
- Budget check before every LLM/tool invocation.
- Agno Team `session_id = str(run_id)`; `user_id` set for isolation.
- Cold LinkedIn connect in **deeplink mode only** — no API send; adapter returns `{type:"deeplink", url, note}`; approval queue renders.

## Definition of done
- [ ] `test_f07_happy_path`: one tick end-to-end with mocks → 5 prospects → 5 approval queue drafts → Agno session persisted.
- [ ] `test_f07_resume`: kill mid-stage; retry short-circuits on observation; no duplicate Zernio calls.
- [ ] `test_f07_prerequisites`: failed prerequisite → status paused, no tools called.
- [ ] Langfuse trace shows Team run with member interactions.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/24-agent-f07/log.md`
