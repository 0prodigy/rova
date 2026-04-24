# ADR 009 — Trace Schema: Thought / Action / Outcome

## Context
Rova's moat is the trace of every agent decision. We need a structure that is terse (per Principle §6), queryable, and surfaces cleanly in UI.

## Decision
Every agent node emits a single `agent_observations` row with:

- `thought: text` — one sentence (LLM-produced, bounded to 200 chars by prompt).
- `action: jsonb` — `{ tool: string, args: object }` typed by tool contract.
- `outcome: jsonb` — `{ ok: bool, result: object | null, error: object | null }` typed to tool return.

Plus sidecar fields: `otel_trace_id`, `langfuse_trace_id`, `cost_usd`, `tokens`, `node_id`, `tick`.

Row is written in the **same DB transaction** as the external side-effect (via `WITH` CTE or explicit txn scope). No "log later" channel.

## Consequences
- UI observation log renders three aligned columns: thought | action | outcome.
- Memory `learn` node pulls triples for reflection.
- Full-text search on `thought` via `tsvector` index.
- Schema change is costly — locked.

## Alternatives rejected
- **Langfuse-only tracing** — trace TTL is 30 days; Rova needs long-lived learning.
- **Freeform event log** — hard to query, hard to learn from, hard to render.
- **Separate thought/action/outcome tables** — over-normalised; every row is always the triple.
