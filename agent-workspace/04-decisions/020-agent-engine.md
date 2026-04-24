# ADR-020 — Agent engine

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Depends on research:** `agent-workspace/05-research/drop-in-engines.md`, `goal-completion-agents.md`, `engines-live-recheck-2026-04-25.md`.

## Context
Rova needs a durable agent runtime that (a) resumes from checkpoint across process restarts, (b) has first-class human-in-the-loop interrupt primitives, (c) exposes a typed tool-call / action-observation loop, (d) is MIT/Apache-licensed OSS with active maintenance, (e) is Python-native. Live re-verification on 2026-04-25 surveyed LangGraph, deepagents, OpenHands, and the Claude Agent SDK.

## Decision
**LangGraph 1.x (Python) as the core agent runtime, with deepagents (pinned) as the Plan-and-Execute + sub-agent pattern layer on top.**

- **Graph shape:** Plan-and-Execute with deepagents-style sub-agents (`planner`, `executor`, `critic`, plus per-tool sub-agents). The top-level graph owns the four interrupt kinds (intake / prereq-fix / approval / replan-confirm). Sub-agents are stateless call-outs from the executor node — they do not own durability state.
- **Durability:** LangGraph Postgres checkpointer against the same Supabase Postgres the control plane uses. `thread_id = agent_run_id` so one run = one thread. Crashed worker resumes the thread from the last committed checkpoint; side effects are gated by the approval queue and `processed_webhook_events`-style idempotency on outbound tool calls (see ADR-027).
- **Interrupts:** native `interrupt()` primitives. Four typed interrupt reasons persisted to `agent_runs.wait_reason` (intake | prereq_fix | approval | replan_confirm) per ADR-028.
- **Event surface:** every node emits a structured `{thought, action, outcome}` triple in the same transaction as the external side effect. A thin `Engine` adapter publishes these as `EngineEvent`s on a Redis Stream for the operator UI and Langfuse; the adapter is shallow enough that a future engine swap (e.g. OpenHands V1 for sandboxed code-exec loops) is a matter of re-implementing the adapter, not rewriting the graph.
- **Version pins:** LangGraph `>=1.0,<2.0`; deepagents `==0.5.3` initially, with a weekly upstream check because it is pre-1.0 and API may drift. If deepagents disappears or drifts, we copy its core classes in-tree per `PRINCIPLES.md §4`.

## Alternatives considered (with live 2026-04-25 evidence)
1. **OpenHands (V0 now, V1 SDK in flight).** MIT, 72k★, active — but V0 agent system is being deprecated, V1 Python SDK tracked in issue #10522 and not yet GA, and crash-resume checkpointing is not clearly documented. Red flag: anything built against today's V0 surface carries a forced-migration cost. **Kept as a tier-2 candidate** specifically for sandboxed code-exec sub-agents (its Action/Observation runtime is the best in class) behind the Engine adapter — introduced only when V1 SDK stabilises.
2. **Claude Agent SDK (Python v0.1.66).** Good tool-use client for Claude specifically, HITL via hooks works, but session resume across crashes is not a first-class documented feature, and the SDK is pre-1.0 with an open upstream issue (#120 TS) on clean interruption. **Rejected for the runtime role.** Still acceptable for one-shot Claude-only tool calls (e.g. a specialised sub-agent that only talks to Claude), but we do not depend on it for durability.
3. **Roll our own state machine.** Rejected: `PRINCIPLES.md §4` OSS-first; LangGraph substantially solves it.
4. **LangGraph without deepagents.** Viable fallback. deepagents is a pattern layer, not a dependency — if it breaks we inline its patterns.

## Consequences
- `rova-agent` (FastAPI) service runs LangGraph inside an Inngest durable step wrapper. Inngest handles cron/event-triggered entry and retry boundaries; LangGraph handles the inner plan/execute/checkpoint.
- Postgres checkpointer adds two tables (`checkpoints`, `checkpoint_writes`) in a dedicated `langgraph` schema. Migration is ticket T-P0-003.
- An `Engine` protocol (`start / resume / pause / cancel / snapshot` producing typed `EngineEvent`s) is defined in `rova-agent/src/rova_agent/engine/protocol.py`. The LangGraph implementation is the only one in v1. OpenHands implementation is a future ticket gated on V1 SDK GA.
- Anti-verbosity doctrine (`PRINCIPLES.md §6`): every node's system prompt enforces terse structured output — thought ≤200 chars, action = typed tool call, outcome = typed event. Node-level prompt versions live in `rova-agent/prompts/` per ADR-027.
- The runtime **does not** own approval-queue state, observation writes, or skill retrieval — those live in control-plane services invoked via tools. Engine layer stays thin.

## References
- `agent-workspace/05-research/engines-live-recheck-2026-04-25.md`
- `agent-workspace/05-research/drop-in-engines.md`
- `agent-workspace/05-research/goal-completion-agents.md`
- LangGraph: https://github.com/langchain-ai/langgraph
- deepagents: https://github.com/langchain-ai/deepagents
- OpenHands: https://github.com/All-Hands-AI/OpenHands (tier-2, future)
