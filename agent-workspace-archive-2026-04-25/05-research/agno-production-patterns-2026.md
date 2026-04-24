# Agno Production Patterns (April 2026)

Authoritative reference for implementers. Cite this file from every brief that touches `rova-agent/`.

## 1. What Agno is

Agno (`agno-agi/agno`, MPL-2.0) is a Python-first, high-throughput agent framework. It ships:

- `Agent` — the atomic unit: model + tools + session + memory.
- `Team` — a set of `Agent`s coordinated by a leader, with four execution modes: `coordinate`, `route`, `broadcast`, `tasks`.
- Database abstraction (`agno.db.postgres.PostgresDb`, legacy `agno.storage.postgres.PostgresStorage`) — persists sessions, messages, memories.
- Memory v2 with topic extraction and user-scoped long-term facts (`agno_memories` table by default).
- Tool system via `@tool` decorator (typed function → JSON schema via docstrings + annotations).
- HITL primitives (`requires_confirmation`, `requires_user_input`, `external_execution`) that pause a run and make it resumable.

Refs:
- Agno repo: https://github.com/agno-agi/agno
- Agno docs root: https://docs.agno.com/
- Cookbook map: https://github.com/agno-agi/agno/tree/main/cookbook (categories `02_agents`, `03_teams`, `04_workflows`, `06_storage`, `11_memory`)
- WorkOS intro: https://workos.com/blog/agno-the-agent-framework-for-python-teams
- DigitalOcean overview: https://www.digitalocean.com/community/conceptual-articles/agno-fast-scalable-multi-agent-framework

## 2. Durability story (vs LangGraph)

Agno does **not** ship LangGraph-style automatic per-node checkpointing. Instead:

- Session state (message history, tool-call trace, intermediate state) is persisted to `PostgresDb` / `PostgresStorage` at the end of every `agent.run()` / `team.run()` call.
- Re-instantiating the agent with the same `session_id` rehydrates that state.
- HITL (`requires_confirmation=True`) returns a paused run; a separate call resumes it.

Implication for Rova: durability must be driven at a **higher granularity** than a single LangGraph node. We use **Inngest** as the event-sourced control plane. Each "node" in our old graph becomes an Inngest step that:

1. Loads `AgentState` from Postgres (our state row, keyed by `run_id`).
2. Constructs an `Agent` (or `Team`) with `session_id=run_id` so Agno hydrates its own session state.
3. Runs a single decide-act iteration.
4. Persists results + next-wake signal.
5. Emits the next Inngest event (or sleeps via `step.sleep_until`).

If that step crashes, Inngest retries; Agno rehydrates its session from `PostgresDb`; our `AgentState` is loaded unchanged because the step was idempotent.

Relevant open issues we worked around:
- https://github.com/agno-agi/agno/issues/2548 — `auto_upgrade_schema` team-session column bug (solved by pinning schema and running our own migration for team sessions).
- https://github.com/agno-agi/agno/issues/2497 — Team context across REST calls when `session_id` is consistent (we confirm by always threading `session_id=run_id`).
- https://github.com/agno-agi/agno/issues/3125 — async Postgres storage feature request; we use sync storage in Inngest steps, which is fine.

Refs:
- LangGraph durable execution docs (for contrast): https://docs.langchain.com/oss/python/langgraph/durable-execution
- ZenML comparison: https://www.zenml.io/blog/agno-vs-langgraph
- Langwatch comparison: https://langwatch.ai/blog/best-ai-agent-frameworks-in-2025-comparing-langgraph-dspy-crewai-agno-and-more

## 3. Storage: PostgresDb / PostgresStorage on Supabase

We use Supabase Postgres as Agno's backing DB. Two relevant classes:

### 3.1 Modern: `agno.db.postgres.PostgresDb`
```python
from agno.db.postgres import PostgresDb

db = PostgresDb(
    db_url=os.environ["SUPABASE_DB_URL"],
    schema="agno_sessions",
    # table names auto-derived; override via session_table / memory_table / metrics_table
)
```
Docs: https://docs.agno.com/reference/storage/postgres ; https://docs.agno.com/storage/postgres

### 3.2 Legacy (still widely used): `agno.storage.postgres.PostgresStorage`
```python
from agno.storage.postgres import PostgresStorage

storage = PostgresStorage(
    table_name="agno_agent_sessions",
    db_url=os.environ["SUPABASE_DB_URL"],
    schema="agno_sessions",
    auto_upgrade_schema=True,   # DO NOT use in prod for team sessions (issue #2548)
    mode="agent",               # or "team" for Team sessions
)
```

### 3.3 Decision for Rova
We **migration-lock** Agno's tables rather than let `auto_upgrade_schema=True` run in production. Rationale: deterministic migrations, no schema drift, clean RLS policy attachment. We copy Agno's DDL into `014_agno_storage.sql` (replaces the old LangGraph migration) and pass `auto_upgrade_schema=False` at runtime. A CI job runs `auto_upgrade_schema=True` against an empty DB and diffs the resulting DDL against our migration file; drift fails CI.

Tables created (per Agno source and cookbook `06_storage/postgres`):
- `agno_sessions` (or your named table) — session id, user_id, agent_id, memory blob, runs, metrics.
- `agno_memories` — long-term memories (memory_id, memory, topics, input, user_id, agent_id, team_id, updated_at).
- `agno_metrics` — per-run token/cost counters.
- `agno_evals` (if using evals).

Isolation: all Agno tables live in a dedicated schema (`agno_sessions`). Our own domain tables stay in `public`. Service-role-only access; no direct client reads.

Refs:
- https://docs.agno.com/storage/postgres
- https://docs.agno.com/examples/concepts/storage/workflow_storage/postgres
- https://github.com/agno-agi/agno/tree/main/cookbook/06_storage

## 4. Memory v2: PgMemory + pgvector

Agno memory is stored in `agno_memories`; vector retrieval is handled via Agno's knowledge/RAG layer (`agno.knowledge.*`). For our "long-term user memory" requirement we keep the schema we already designed (`agent_memory_long` with `vector(768)`) and write through a thin adapter that satisfies Agno's memory interface, so agents can call Agno's memory APIs and also so we can run raw pgvector queries directly from tools.

Concretely:
- Short-term = Agno's session message history (in `agno_sessions.memory`).
- Long-term = our `agent_memory_long` pgvector table, read/written by `tools/memory.py`; Agno's `add_memory_references=True` can pull via a custom `MemoryDb` impl that queries the same table.

Refs:
- https://docs.agno.com/agents/memory
- https://github.com/agno-agi/agno/tree/main/cookbook/11_memory

## 5. Teams

`Team` lets a leader LLM coordinate member `Agent`s. Modes (https://www.agno.com/changelog/orchestrate-multi-agent-teams-with-four-built-in-execution-modes):

- `coordinate` — leader delegates, synthesises results.
- `route` — leader picks exactly one specialist and returns their output.
- `broadcast` — leader fans out to all members in parallel.
- `tasks` — leader decomposes the goal into tasks executed sequentially/parallel.

F-07 / F-08 map to `coordinate` teams:

```python
from agno.agent import Agent
from agno.team import Team
from agno.models.google import Gemini
from agno.storage.postgres import PostgresStorage

def build_f07_team(storage: PostgresStorage, user_ctx) -> Team:
    discoverer = Agent(
        name="Recruiter Discoverer",
        model=Gemini(id="gemini-2.0-flash"),
        tools=[search_web, scrape_url],
        instructions="...")
    drafter = Agent(
        name="Outreach Drafter",
        model=Gemini(id="gemini-2.0-flash"),
        tools=[llm_draft, guardrail_check],
        instructions="...")
    sender = Agent(
        name="Approval Enqueuer",
        model=Gemini(id="gemini-2.0-flash"),
        tools=[approval_enqueue, memory_write],
        instructions="...")
    return Team(
        name="F07 Interview Team",
        mode="coordinate",
        model=Gemini(id="gemini-2.0-flash"),
        members=[discoverer, drafter, sender],
        storage=storage,
        session_id=str(user_ctx.run_id),
        share_member_interactions=True,
    )
```

Refs:
- https://docs.agno.com/examples/teams/modes/coordinate/with-tools
- https://medium.com/@raghavenderreddy1212/exploring-agno-framework-team-route-mode-07f3f9012108

## 6. Tool contract (`@tool`)

Docs: https://docs.agno.com/tools/tool-decorator

```python
from agno.tools import tool
from pydantic import BaseModel

class DMSendResult(BaseModel):
    platform_message_id: str
    cost_usd: float

@tool(
    name="zernio_send_dm",
    description="Send a direct message via Zernio.",
    requires_confirmation=False,   # we gate via approval_queue, not tool HITL
    cache_results=False,
    tool_hooks=[cost_meter_hook, otel_hook, observe_hook],
)
def zernio_send_dm(
    user_id: str,
    account_id: str,
    recipient: str,
    text: str,
    idempotency_key: str,
) -> DMSendResult:
    """Send a DM through the platform adapter.

    Args:
        user_id: Rova user id (must match session's user_id).
        account_id: Zernio account id for the sending account.
        recipient: Handle / profile url of recipient.
        text: DM body (guardrails already applied upstream).
        idempotency_key: `run_id:node_id:attempt`.
    """
    ...
```

Key points:
- Agno auto-generates JSON schema from type hints + docstrings.
- `tool_hooks` run before/after; we attach cost-metering, OTel span wrapping, and `agent_observations` write.
- `requires_confirmation` pauses the run in-place. We **do not** use this for user approval; our approval queue is an external queue (Inngest + UI). `requires_confirmation` is reserved for programmatic gates (e.g., a tool that wants to confirm its own typed args against a policy before proceeding).

Refs:
- https://deepwiki.com/agno-agi/agno/4-tools-and-extensions
- https://docs.agno.com/tools/functions

## 7. HITL + Resume pattern

Docs: https://docs.agno.com/agent-os/usage/hitl

Agno's HITL returns a paused run object. For Rova we **bypass** Agno's pause and use **Inngest events** instead: when a draft lands, the drafter agent calls `approval_enqueue` (a plain tool), returns, and the current Inngest step ends. A later event (`rova/run.approved`) invokes a new Inngest step that instantiates the sender `Agent` with the same `session_id` and runs it. Agno rehydrates the session from Postgres transparently.

Why not Agno's native pause: it couples pause semantics to a single Python process. Inngest gives us weeks-long pauses across process restarts for free.

## 8. Observability — Langfuse via OpenTelemetry

Docs:
- https://langfuse.com/integrations/frameworks/agno-agents
- https://docs.agno.com/integrations/observability/langfuse

Setup (exact code path for us):

```python
# observability/__init__.py
import os, openlit
from langfuse import get_client

def init_langfuse():
    langfuse = get_client()              # reads LANGFUSE_* env vars
    openlit.init(tracer=langfuse._otel_tracer, disable_batch=False)
```

`openlit` auto-instruments Agno + the underlying Gemini/OpenAI/Anthropic SDK so every `agent.run()` produces a Langfuse trace. Our own OTel setup (`opentelemetry-sdk` + `instrumentation-fastapi` + `instrumentation-httpx` + `instrumentation-asyncpg`) remains; it exports to Grafana Cloud via OTLP HTTP. Langfuse and Grafana can share a single tracer provider.

## 9. FastAPI + Modal deployment

Known gotcha: `nest_asyncio` (which some Agno examples use) is incompatible with `uvloop`. Uvicorn on Modal uses `uvloop` by default. Fix: start uvicorn with `--loop asyncio` or run in a thread pool. Our `modal_app.py` sets `loop="asyncio"` explicitly.

Refs:
- https://langfuse.com/integrations/frameworks/agno-agents (mentions uvloop incompatibility)
- `wassim249/fastapi-langgraph-agent-production-ready-template` — still useful for FastAPI + secrets pattern; swap LangGraph imports for Agno.

## 10. Observed limitations / escape hatch to LangGraph

Agno lacks:
- Typed, branching state machine with declarative edges.
- Per-node automatic checkpointing.
- Built-in `interrupt()` that Inngest can directly observe.

If a future goal needs:
- typed conditional branching over ≥5 paths,
- cycles with per-iteration checkpoints inspected by external systems,
- time-travel debug replay of node-level state,

…we escape to LangGraph for that one goal, wired behind the same Inngest step boundary. ADR-001 documents this explicitly.

## 11. Citations (load-bearing, rollup)

- https://github.com/agno-agi/agno
- https://docs.agno.com/
- https://docs.agno.com/reference/storage/postgres
- https://docs.agno.com/storage/postgres
- https://docs.agno.com/examples/concepts/storage/workflow_storage/postgres
- https://docs.agno.com/agents/memory
- https://docs.agno.com/tools/tool-decorator
- https://docs.agno.com/tools/functions
- https://docs.agno.com/agent-os/usage/hitl
- https://docs.agno.com/integrations/observability/langfuse
- https://docs.agno.com/examples/teams/modes/coordinate/with-tools
- https://langfuse.com/integrations/frameworks/agno-agents
- https://www.agno.com/changelog/orchestrate-multi-agent-teams-with-four-built-in-execution-modes
- https://www.agno.com/changelog/enforce-human-approval-for-mcp-tool-calls
- https://www.zenml.io/blog/agno-vs-langgraph
- https://langwatch.ai/blog/best-ai-agent-frameworks-in-2025-comparing-langgraph-dspy-crewai-agno-and-more
- https://workos.com/blog/agno-the-agent-framework-for-python-teams
- https://www.digitalocean.com/community/conceptual-articles/agno-fast-scalable-multi-agent-framework
- https://deepwiki.com/agno-agi/agno
- https://deepwiki.com/agno-agi/agno/4-tools-and-extensions
- https://github.com/agno-agi/agno/issues/2548
- https://github.com/agno-agi/agno/issues/2497
- https://github.com/agno-agi/agno/issues/3125
- https://medium.com/@raghavenderreddy1212/exploring-agno-framework-team-route-mode-07f3f9012108
- https://docs.langchain.com/oss/python/langgraph/durable-execution
