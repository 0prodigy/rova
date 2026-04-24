# ADR-028 — Observability & operator visibility

**Status:** STUB.
**Owner:** rova-planner.
**Depends on research:** `agent-observability.md`.

## Context
Founder's top complaint: "no visibility on what agent is doing / waiting on / next run". Research proposes extending `agent_runs` with 6 columns (`current_node_id`, `current_thought`, `wait_reason`, `wait_ref`, `next_tick_at`, `goal_metric` jsonb) + Supabase Realtime channel-per-run + per-goal Operator page. OSS trace store needed (self-hosted Langfuse or compatible) to keep core-path invariant.

## Options considered
1. **Supabase Realtime + 6-col `agent_runs` extension + self-hosted Langfuse + OTel spans.** Research-preferred.
2. **Hosted Langfuse cloud** — OPTIONAL upgrade only; not on core path.
3. **Grafana Cloud** — OPTIONAL.

## Decision
TBD. Preferred: option 1 core.

## Consequences
TBD.

## References
- `agent-workspace/05-research/agent-observability.md`
