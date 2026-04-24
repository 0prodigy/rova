# Rova Agent Flow — Complete System Diagram

## ASCII Architecture

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           BROWSER (Next.js)                             │
│                                                                         │
│  Onboarding.tsx ──► POST /api/goals/activate ──► Dashboard page.tsx     │
│  handleDone()       route.ts:POST()               useAgentObservations  │
│                                                    useApprovals          │
└────────────┬────────────────────────┬──────────────────────┬────────────┘
             │                        │                      │
             ▼                        ▼                      ▼
┌────────────────────┐  ┌─────────────────────┐  ┌──────────────────────┐
│   Supabase (DB)    │  │   Inngest Dev CLI    │  │  GET /api/agent/*    │
│                    │  │   :8288              │  │  observations/       │
│  goals       ◄────┤  │                      │  │  approvals/          │
│  profiles    ◄────┤  │  Event Bus:          │  │  runs/               │
│  agent_runs  ◄────┤  │  rova/goal.activated │  │                      │
│  agent_obs   ◄────┤  │  rova/approval.*     │  │  Reads agent_obs,    │
│  agent_steps ◄────┤  │  rova/goal.tick      │  │  approval_queue,     │
│  approval_q  ◄────┤  │  rova/run.*          │  │  agent_runs via      │
│  social_accs      │  │                      │  │  Supabase service    │
│  agent_memory     │  └──────────┬───────────┘  └──────────────────────┘
└───────────────────┘             │
                                  │  HTTP POST /api/inngest
                                  ▼
┌─────────────────────────────────────────────────────────────────────────┐
│                    rova-agent (FastAPI :8000)                            │
│                                                                         │
│  main.py ──► _mount_inngest() ──► serve(client, functions)              │
│                                                                         │
│  ┌──────────────────────────────────────────────────────────────────┐   │
│  │  workflows/__init__.py  get_all_functions()                      │   │
│  │                                                                  │   │
│  │  ┌─────────────────┐ ┌────────────────┐ ┌────────────────────┐  │   │
│  │  │ triggers.py     │ │ f07_linkedin.py│ │ f08_instagram.py   │  │   │
│  │  │                 │ │                │ │                    │  │   │
│  │  │ goal-activated  │ │ f07-goal-run   │ │ f08-goal-run       │  │   │
│  │  │   -init         │ │ f07-goal-tick  │ │ f08-goal-tick      │  │   │
│  │  │ approval-decided│ │                │ │                    │  │   │
│  │  │   -handler      │ └───────┬────────┘ └────────┬───────────┘  │   │
│  │  │ outcome-observed│         │                    │              │   │
│  │  │   -handler      │         ▼                    ▼              │   │
│  │  └─────────────────┘  ┌─────────────────────────────────────┐   │   │
│  │                       │  goal_loop.py  (shared steps)       │   │   │
│  │  ┌─────────────────┐  │                                     │   │   │
│  │  │ crons.py        │  │  rehydrate_session()                │   │   │
│  │  │ daily-goal-tick │  │  preflight_checks()                 │   │   │
│  │  │ weekly-report   │  │  plan_tactics()                     │   │   │
│  │  │ outcome-poll    │  │  discovery()                        │   │   │
│  │  └─────────────────┘  │  draft_assets()                     │   │   │
│  │                       │  enqueue_for_approval()             │   │   │
│  │                       │  execute_action()                   │   │   │
│  │                       │  record_outcome()                   │   │   │
│  │                       │  learn()                            │   │   │
│  │                       │  load_agent_state()                 │   │   │
│  │                       │  persist_agent_state()              │   │   │
│  │                       └──────────┬──────────────────────────┘   │   │
│  └──────────────────────────────────┼──────────────────────────────┘   │
│                                     │                                   │
│  ┌──────────────────────────────────▼──────────────────────────────┐   │
│  │  agents/f07/                                                    │   │
│  │  ├── team.py        build_f07_team()  → Agno Team (5 agents)   │   │
│  │  ├── handlers.py    run_tick()        → orchestrates one tick   │   │
│  │  ├── preflight.py   run_preflight()   → F07-specific checks    │   │
│  │  └── state.py       F07State          → tick-level snapshot     │   │
│  └─────────────────────────────────────────────────────────────────┘   │
│                                                                         │
│  ┌─────────────────┐  ┌──────────────────┐  ┌──────────────────────┐   │
│  │ agno_runtime.py │  │ guardrails/      │  │ adapters/            │   │
│  │ PostgresDb      │  │ chain.py         │  │ registry.py          │   │
│  │ get_team_storage│  │ toxicity.py      │  │ linkedin_adapter.py  │   │
│  └─────────────────┘  │ brand_safety.py  │  │ instagram_adapter.py │   │
│                        └──────────────────┘  └──────────────────────┘   │
└─────────────────────────────────────────────────────────────────────────┘
```

## Event Chain (Stage Progression)

```
Browser: "Activate agent"
  │
  ▼
POST /api/goals/activate ─── route.ts:POST()
  │  Writes: goals, profiles, agent_runs
  │  Emits:  rova/goal.activated {run_id, user_id, goal, params}
  │
  ├──► triggers.py:goal_activated_init()
  │    Writes: agent_runs (idempotent ON CONFLICT)
  │
  ├──► f07_linkedin.py:f07_run()  [guard: goal == f07_linkedin_interview]
  │    │
  │    ▼
  │  STAGE: prerequisites_check
  │  │  goal_loop.py:rehydrate_session()     → load state from agent_runs
  │  │  goal_loop.py:preflight_checks()      → check account, budget, caps
  │  │  agents/f07/preflight.py:run_preflight() → F07-specific checks
  │  │  Writes: agent_observations (thought), agent_steps
  │  │  Emits:  rova/goal.activated {stage: "strategy_plan"}
  │  │
  │  ▼
  │  STAGE: strategy_plan
  │  │  agents/f07/handlers.py:run_tick()    → build team, call LLM
  │  │  agents/f07/team.py:build_f07_team()  → Agno Team (OpenAI/Gemini)
  │  │  goal_loop.py:plan_tactics()          → team.run(prompt) → OutreachStep[]
  │  │  Writes: agent_observations, agent_steps, agent_runs.state
  │  │  Emits:  rova/goal.activated {stage: "discover_prospects"}
  │  │
  │  ▼
  │  STAGE: discover_prospects
  │  │  goal_loop.py:discovery()             → team.run(query) → Prospect[]
  │  │  Writes: agent_observations, agent_steps, agent_runs.state
  │  │  Emits:  rova/goal.activated {stage: "draft_warmup_actions"}
  │  │
  │  ▼
  │  STAGE: draft_warmup_actions
  │  │  goal_loop.py:draft_assets()          → team.run(prompt) → ActionRef[]
  │  │  guardrails/chain.py:guard_output()   → toxicity + brand safety check
  │  │  Writes: agent_observations, agent_steps
  │  │  Emits:  rova/goal.activated {stage: "draft_connection_notes"}
  │  │
  │  ▼
  │  STAGE: draft_connection_notes
  │  │  (same as draft_warmup_actions with different prompt)
  │  │  Emits:  rova/goal.activated {stage: "enqueue_for_approval"}
  │  │
  │  ▼
  │  STAGE: enqueue_for_approval
  │  │  goal_loop.py:enqueue_for_approval()  → INSERT approval_queue rows
  │  │  Writes: approval_queue (status=pending), agent_observations
  │  │  Emits:  rova/approval.pending (UI notification)
  │  │  Emits:  rova/goal.activated {stage: "wait_for_approval"}
  │  │
  │  ▼
  │  STAGE: wait_for_approval
  │  │  step.wait_for_event("rova/approval.decided", timeout="72h")
  │  │
  │  │  ◄── User approves in dashboard ──────────────────────────┐
  │  │      POST /api/agent/approvals/[id]/approve               │
  │  │        Writes: approval_queue (status=approved)            │
  │  │        Emits:  rova/approval.decided                      │
  │  │          │                                                 │
  │  │          ├──► triggers.py:approval_decided_handler()       │
  │  │          │    Writes: approval_queue (decided_at)          │
  │  │          │    Emits:  rova/goal.activated {stage: "execute_action"}
  │  │          │                                                 │
  │  │          └──► f07_run resumes from wait_for_approval       │
  │  │                                                            │
  │  ▼
  │  STAGE: execute_action
  │  │  goal_loop.py:execute_action()
  │  │  adapters/registry.py → linkedin_adapter.py (or deeplink)
  │  │  Writes: agent_observations, intent_log
  │  │  Emits:  rova/goal.activated {stage: "record_outcome"}
  │  │
  │  ▼
  │  STAGE: follow_up_day4 / day8 / day14  (F-07 cadence)
  │  │  (sleeps, then drafts follow-up DMs)
  │  │
  │  ▼
  │  STAGE: record_outcome
  │  │  goal_loop.py:record_outcome()
  │  │  Emits:  rova/goal.activated {stage: "learn"}
  │  │
  │  ▼
  │  STAGE: learn
  │  │  goal_loop.py:learn()                 → team.run(reflect_prompt)
  │  │  Writes: agent_memory_long (lessons), agent_observations
  │  │  Emits:  rova/goal.activated {stage: "schedule_next_tick"}
  │  │
  │  ▼
  │  STAGE: schedule_next_tick
  │  │  goal_loop.py:compute_next_wake()
  │  │  Sleeps until next evaluation window
  │  │  Increments tick counter
  │  │  Emits:  rova/goal.tick
  │  │
  │  ▼
  │  (Daily cron or tick event restarts from prerequisites_check)
  │
  └──► f08_instagram.py:f08_run()  [guard: goal == f08_instagram_collab]
       (Same structure, different platform/cadence/prompts)
```

## File Reference

### Next.js (app/)

| File | Key Functions | Purpose |
|------|--------------|---------|
| `src/components/handoff/Onboarding.tsx` | `handleDone()` | UI: goal selection + activate |
| `src/app/api/goals/activate/route.ts` | `POST()` | Insert goal + agent_run, emit Inngest event |
| `src/app/api/agent/observations/route.ts` | `GET()` | Read observations for dashboard |
| `src/app/api/agent/approvals/route.ts` | `GET()` | List approval queue items |
| `src/app/api/agent/approvals/[id]/approve/route.ts` | `POST()` | Approve + emit event |
| `src/app/api/agent/approvals/[id]/reject/route.ts` | `POST()` | Reject + pause run |
| `src/app/api/agent/runs/route.ts` | `GET()` | List agent runs |
| `src/app/api/agent/chat/route.ts` | `POST()` | Direct chat with agent (Gemini/OpenAI) |
| `src/app/dashboard/page.tsx` | `DashboardPage()` | Shows observations + approvals |
| `src/app/dashboard/agent/chat/page.tsx` | `AgentChatPage()` | Chat UI |
| `src/hooks/useAgentObservations.ts` | `useAgentObservations()` | Poll observations |
| `src/hooks/useApprovals.ts` | `useApprovals()` | Poll approvals, approve/reject |
| `src/hooks/useAgentRuns.ts` | `useAgentRuns()` | Fetch runs |
| `src/components/handoff/Shell.tsx` | `Sidebar()`, `Topbar()` | Dynamic agent status |

### Python Agent (rova-agent/src/rova_agent/)

| File | Key Functions | Purpose |
|------|--------------|---------|
| `main.py` | `create_app()`, `_mount_inngest()` | FastAPI boot, Inngest serve |
| `db.py` | `create_pool()`, `get_pool()` | asyncpg connection pool |
| `agno_runtime.py` | `get_team_storage()`, `PostgresDb` | Agno session DB |
| `settings.py` | `get_settings()` | Env config (Pydantic) |
| **Workflows** | | |
| `workflows/__init__.py` | `get_all_functions()`, `get_inngest_client()` | Register all Inngest fns |
| `workflows/state.py` | `AgentState`, `GoalActivatedData`, etc. | Pydantic contracts |
| `workflows/goal_loop.py` | `load_agent_state()`, `preflight_checks()`, `plan_tactics()`, `discovery()`, `draft_assets()`, `enqueue_for_approval()`, `execute_action()`, `learn()` | Shared step implementations |
| `workflows/f07_linkedin.py` | `f07_run()`, `_emit_stage_done()` | F-07 Inngest function + stage dispatch |
| `workflows/f08_instagram.py` | `f08_run()`, `_emit_stage_done()` | F-08 Inngest function + stage dispatch |
| `workflows/triggers.py` | `goal_activated_init()`, `approval_decided_handler()`, `outcome_observed_handler()` | Event-triggered helpers |
| `workflows/crons.py` | `daily_goal_tick()`, `weekly_report()` | Scheduled functions |
| `workflows/idempotency.py` | `observation_exists()`, `write_observation()`, `record_step_started()`, `record_step_complete()` | Dedup + observation writes |
| **F-07 Agent** | | |
| `agents/f07/team.py` | `build_f07_team()` | Agno Team (5 agents: Leader, Discoverer, Drafter, Actor, Reflector) |
| `agents/f07/handlers.py` | `run_tick()`, `_synthesise_f07_state()` | Orchestrate one tick |
| `agents/f07/preflight.py` | `run_preflight()` | F07-specific checks (LinkedIn platform prereqs) |
| `agents/f07/state.py` | `F07State` | Tick-level snapshot |
| **Guardrails** | | |
| `guardrails/__init__.py` | `guard_output()` | Entry point |
| `guardrails/chain.py` | `run_chain()` | Toxicity + brand safety pipeline |
| **Adapters** | | |
| `adapters/registry.py` | `get_registry()`, `resolve()` | Platform adapter resolution |
| `adapters/providers/linkedin_adapter.py` | `LinkedInProvider` | LinkedIn via platform adapter (P5) |

### Database Tables

| Table | Written By | Read By |
|-------|-----------|---------|
| `goals` | activate route | — |
| `profiles` | activate route | preflight.py |
| `agent_runs` | activate route, triggers.py, goal_loop.py | goal_loop.py, observations API, runs API, Shell.tsx |
| `agent_observations` | goal_loop.py (every step) | observations API, dashboard |
| `agent_steps` | goal_loop.py (every step) | — |
| `approval_queue` | goal_loop.py (enqueue) | approvals API, triggers.py |
| `social_accounts` | platform adapter sync | preflight_checks() |
| `agent_memory_long` | learn step | discovery/draft prompts |
| `usage_events` | LLM calls | handlers.py (cost check) |

### Inngest Events

| Event | Emitted By | Consumed By |
|-------|-----------|-------------|
| `rova/goal.activated` | activate route, `_emit_stage_done()` | goal-activated-init, f07-goal-run, f08-goal-run |
| `rova/goal.tick` | `_emit_goal_tick()`, daily cron | f07-goal-tick, f08-goal-tick |
| `rova/approval.decided` | approve/reject API routes | approval-decided-handler, f07/f08 `wait_for_approval` |
| `rova/approval.pending` | `_emit_approval_notification()` | (UI notification, not consumed by functions) |
| `rova/run.halted` | `_emit_halt_event()` | (UI notification) |
| `rova/outcome.observed` | platform adapter webhooks / polling | outcome-observed-handler |
