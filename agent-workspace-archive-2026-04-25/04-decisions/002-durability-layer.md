# ADR 002 — Durability: Inngest (primary) + Agno PostgresStorage (session state)

## Context
Agents run for days/weeks. Must survive process restarts, resume from last committed action, and fire scheduled ticks. Agno does not ship LangGraph-style per-node checkpointers; its durability primitive is session persistence to Postgres at each `agent.run()` boundary.

## Decision
- **Primary durability layer: Inngest Cloud** (free 50k steps/mo). Each state transition in a goal loop is a separate Inngest step.
- **Session state: Agno `PostgresStorage` on Supabase** (schema `agno_sessions`). `session_id = run_id`. Agent + team runs hydrate their own memory/message history from this table.
- **Our domain state: `agent_runs` / `agent_steps` / `agent_observations`** — the event-sourced log of what happened, owned by us, not Agno.

## Event-sourced resume model
One "node" = one Inngest step = one `agent.run()` (or `team.run()`) invocation:

```
on Inngest event -> step.run("node_name", fn=...):
    state = load_agent_state(run_id)              # our Postgres row
    agent = build_agent(session_id=str(run_id),
                        storage=agno_postgres,
                        memory=agno_memory,
                        tools=[...])               # Agno rehydrates session msgs
    result = agent.run(prompt=build_prompt(state))
    persist_outcome(run_id, node="name", result)   # write agent_observations, usage_events
    decide_next(state, result)                     # emit next Inngest event or step.sleep_until
```

If the step crashes, Inngest retries with exponential backoff. Our step body is idempotent because every external side-effect is gated on `idempotency_key = run_id:node_id:attempt`, and the first thing a step does is check for a prior observation row with the same key.

## Consequences
- No Temporal dependency.
- No LangGraph checkpointer schema. The migration file previously numbered `014_langgraph_checkpoints.sql` is replaced by `014_agno_storage.sql` (see `12-data-model.md`).
- Inngest free tier (50k steps/mo) carries early launch; escalate path documented in the user decision update.
- Step granularity is larger than a LangGraph node (one step = one LLM call cycle or tool burst). Makes traces cleaner; occasionally means a step does two LLM calls before yielding. Acceptable.
- Langfuse trace is opened per `agent.run()`; Inngest attempt id is attached as a trace attribute so retries show up as sibling traces sharing a `run_id`.

## Alternatives rejected
- **Temporal Cloud** — paid, overkill for v1.
- **LangGraph PG checkpointer** — the prior decision; supplanted by Agno (ADR-001). Keeping LangGraph alongside Agno doubles state-machine surface for no benefit unless a goal needs LangGraph specifically.
- **Self-hosted Redis queue** — operational tax; violates freemium rule.
