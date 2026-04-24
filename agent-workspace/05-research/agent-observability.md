# Agent Observability — what to buy, what to build

_Research: April 2026. Scope: the founder's five visibility questions — what now? / waiting on? / next run? / budget? / goal progress?_

## TL;DR

Langfuse + Inngest together cover **LLM-level traces**, **step-level durable-function status**, and **approval interrupts** — but **neither of them answers the five founder-questions natively for a non-engineer looking at a single goal**. We compose:

- **Langfuse cloud (freemium)** for the "what did the agent think/do last" trace and cost per LLM call.
- **Inngest dashboard** for engineering-level durable-run debugging (dev/ops only — not user-facing).
- **Agent Inbox pattern (copy, don't import)** for approvals in our own dashboard.
- **One Rova-native "Goal Operator" page** built on Supabase tables + Realtime, fed by `agent_runs`, `agent_observations`, `approval_queue`, `usage_events`. This is the user-facing surface.

Do **not** expose Langfuse or Inngest UIs to end-users; they're operator tools.

## What Langfuse + Inngest give us for free

**Langfuse** ([agent graphs GA Nov 2025](https://langfuse.com/changelog/2025-11-05-langfuse-for-agents), [observation types](https://langfuse.com/docs/observability/features/observation-types)):
- Trace tree with `span | generation | tool | agent | retriever | embedding` observation types.
- Agent Graph view (derived from `parent_observation_id` + metadata).
- Log View — flattened trace, Cmd-F searchable.
- Token + USD per generation; per-trace aggregate. Prompt versioning.
- Sessions (multi-run grouping by `session_id = agent_run_id`).

**Inngest** ([pause/resume docs](https://www.inngest.com/docs/guides/pause-functions), [wait-for-event](https://www.inngest.com/docs/features/inngest-functions/steps-workflows/wait-for-event)):
- Run history with status (`Running | Sleeping | Waiting for event | Paused | Completed | Failed | Cancelled`).
- Step-by-step timeline, input/output per step, retry count, sleep/wait-until timestamps.
- Pause/resume/cancel controls, replay.
- Cron schedule visibility (next-run ETA for scheduled functions).

**Gaps (what neither gives us)**
1. Neither knows the **domain goal** ("interviews booked / 20"). Progress % must come from our DB.
2. Neither surfaces **"why is it waiting?"** in user language (pending approval of X, rate-limited on LinkedIn, budget exhausted, waiting for cron tick).
3. Neither shows **per-goal budget burn** vs tier cap.
4. Langfuse doesn't know about Inngest pause/sleep; Inngest doesn't know about LLM cost. **Correlation lives only in our DB.**
5. Not safe to expose to end-users (shows other tenants' metadata in self-hosted; exposes prompt internals).

## Data model for the five questions

One row per agent run in `agent_runs`; every answer is a cheap read.

| Question | Source | Fields | Writer | Reader |
|---|---|---|---|---|
| What now? | `agent_runs` + latest `agent_observations` | `agent_runs.current_node_id`, `current_thought` (<=200 chars), `updated_at` | Agent node on each tick (same tx as observation insert) | Goal page |
| Waiting on? | `agent_runs.wait_reason` enum + `wait_ref` | `wait_reason IN ('approval','rate_limit','sleep','external_event','budget','manual_pause')`, `wait_ref` (approval_id / until_ts / platform / null) | Agent when entering wait; Inngest callback on resume clears it | Goal page + badge on sidebar |
| Next run ETA? | `agent_runs.next_tick_at` | Timestamp; for cron goals = next cron fire, for sleeps = wake time, for waits = null (event-driven) | Set on every sleep/schedule step | Goal page |
| Budget burned? | `usage_events` aggregated → `agent_runs.total_cost_usd` + materialized `usage_monthly` per user | `cost_usd`, `category` | LLM/tool wrappers append on every call | Goal page + settings |
| Goal progress? | `agent_runs.goal_metric` jsonb (`{target:20, current:3, unit:'interviews'}`) + `goal_outcomes` events | Structured per-goal metric computed by the goal's reducer | Goal-specific node (`linkedin_outcome_tracker`, `ig_collab_tracker`) | Goal page progress bar |

All five answers come from **one Supabase query** joining `agent_runs` + latest observation + running sum of `usage_events`. Cheap, indexed, already in our schema (migrations 005/006/009). We only need to **add three columns** to `agent_runs`: `current_node_id`, `current_thought`, `wait_reason`, `wait_ref`, `next_tick_at`, `goal_metric`.

## UI surface recommendation

- **`/dashboard/goals/[id]`** — per-goal Operator page. Hero card shows the 5 answers. Below: live activity feed (observations, last 50), approvals awaiting, cost sparkline, "open full trace in Langfuse" deep-link (admin only, gated by role).
- **`/dashboard/queue`** — existing page, extend with Agent-Inbox-style interrupt cards (allow/edit/respond/ignore), filtered by goal.
- **`/dashboard/settings/usage`** — monthly budget burn from `usage_monthly` view, per-goal breakdown.
- **Global ops console** — deferred; founder uses Langfuse + Inngest dashboards directly.

Do not build a separate "agent console" tab. The goal page **is** the console for that goal.

## Live-status mechanism: **Supabase Realtime (Postgres CDC)**

Chosen over SSE/polling. Justification:
- We already pay for Supabase; no new infra, no new auth path, RLS enforced automatically.
- Changes to `agent_runs` and inserts to `agent_observations` are exactly what we want to stream; Postgres logical replication publishes them natively.
- SSE would need a new FastAPI endpoint + auth + reconnection logic; polling wastes Gemini-tier budget on idle tabs.
- Realtime channel-per-run (`realtime:agent_runs:id=eq.<run_id>`) gives sub-second updates to the goal page; fall back to 10s polling if the subscription drops.
- Write pattern is already "one row per tick" — low volume, well inside free-tier limits (200 concurrent channels).

Agent writes observation + updates `agent_runs` in the same transaction (ADR-009 already mandates this), so the UI sees thought→action→outcome atomically.

## Sources

- [Langfuse for Agents changelog, Nov 2025](https://langfuse.com/changelog/2025-11-05-langfuse-for-agents)
- [Langfuse observation types](https://langfuse.com/docs/observability/features/observation-types)
- [Langfuse agent graphs](https://langfuse.com/docs/observability/features/agent-graphs)
- [Inngest function pausing](https://www.inngest.com/docs/guides/pause-functions)
- [Inngest wait-for-event](https://www.inngest.com/docs/features/inngest-functions/steps-workflows/wait-for-event)
- [LangChain Agent Inbox repo](https://github.com/langchain-ai/agent-inbox)
- [LangChain 1.2 HumanInTheLoopMiddleware (Mar 2026)](https://docs.langchain.com/oss/python/langchain/middleware/built-in)
