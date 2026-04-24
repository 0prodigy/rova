# ADR 001 — Agent Framework: Agno

## Context
Rova needs a Python agent runtime for long-running, stateful, resumable goal loops (F-07, F-08). Candidates: LangGraph, Agno, Pydantic AI, CrewAI, Google ADK, OpenAI Agents SDK. User override (2026-04-18) selects Agno.

## Decision
**Agno** (`agno-agi/agno`, MPL-2.0) is the primary agent framework. Sessions persist to Supabase Postgres via Agno's `PostgresStorage` / `PostgresDb`. Long-running durability is handled by **Inngest** (see ADR-002), not by Agno.

## Rationale
- Agno's `Agent` + `Team` primitives map cleanly to our goal loops (coordinator + specialists per goal).
- Typed `@tool` decorator with auto-generated JSON schema from docstrings matches our tool contract.
- First-class Langfuse integration via `openlit` → OpenTelemetry satisfies the observability commitment.
- `PostgresStorage` on Supabase reuses infra we already pay for.
- Evidence: `agent-workspace/05-research/agno-production-patterns-2026.md`. Cookbook categories `02_agents`, `03_teams`, `06_storage`, `11_memory` show production-grade examples.

## Consequences
- No automatic per-node checkpointing (vs LangGraph). Durability is event-sourced via Inngest steps — each state transition is an Inngest step that rehydrates the Agno session by `session_id=run_id`. See ADR-002.
- Tools are plain typed Python functions with `@tool`. Same cost/rate-limit/safety hooks apply via `tool_hooks`.
- Team-mode coordination (`coordinate` / `route` / `broadcast` / `tasks`) replaces LangGraph nodes for most flows. F-07 and F-08 use `coordinate`.
- We pin schema and set `auto_upgrade_schema=False` in prod (see research §3.3) to avoid the known team-session bug https://github.com/agno-agi/agno/issues/2548.

## Escape hatch — when to still reach for LangGraph
Document in a new ADR before using. Legitimate triggers:
- Typed conditional branching over ≥5 distinct paths with declarative edges.
- Cycles with per-iteration external checkpoints (e.g., time-travel debug replay).
- A goal whose control flow demonstrably cannot be expressed as an Agno Team + Inngest fan-out.

Default answer is "use Agno." No silent LangGraph introductions.

## Alternatives rejected
- **LangGraph 1.1** — stronger per-node checkpointing, but we already have Inngest as the durability backbone; adding LangGraph's checkpointer layers a second state machine on top. User override chose Agno for velocity.
- **Pydantic AI** — single-agent only; external orchestration needed.
- **CrewAI** — no durable session primitive.
- **Google ADK** — no Langfuse integration.
- **OpenAI Agents SDK** — model-locked.

## Evidence
- `agent-workspace/05-research/agno-production-patterns-2026.md`
- `agent-workspace/05-research/agent-framework-2026.md` (prior comparison)
