# ADR-020 — Agent engine

**Status:** STUB — not yet decided.
**Owner:** rova-planner.
**Depends on research:** `agent-workspace/05-research/drop-in-engines.md`, `goal-completion-agents.md`, `openclaw-and-karpathy-autoresearch.md`.

## Context
Rova needs a durable agent engine that runs plan-and-execute loops, calls tools, handles approval interrupts, and resumes from checkpoint across process restarts. Must satisfy the core-path invariant (LLM key + OSS only). Multiple candidates exist: LangGraph Plan-and-Execute + deepagents sub-agents (our research-preferred), OpenHands (MIT, headless, Action/Observation), Claude Agent SDK (tier-2 adapter), hand-rolled.

## Options considered
1. **LangGraph P-E + deepagents** — Python, OSS, checkpointer on Postgres. Matches prior mission-brief lock.
2. **OpenHands drop-in** — MIT, already handles browser/tool loop, but heavier.
3. **Claude Agent SDK** — rich but Anthropic-coupled; tier-2 only.
4. **Hybrid with `Engine` protocol** — infra defines `start/resume/pause/cancel/snapshot` + typed `EngineEvent`s; multiple engines behind the protocol.

## Decision
TBD. Requires live re-verification of maintenance status of each candidate before signing (research caveat noted).

## Consequences
TBD.

## References
- `agent-workspace/05-research/drop-in-engines.md`
- `agent-workspace/05-research/goal-completion-agents.md`
- `agent-workspace/00-plan/00-mission.md` §Locked technical decisions (prior LangGraph lean)
