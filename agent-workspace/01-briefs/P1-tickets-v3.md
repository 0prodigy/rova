# Rova P1 — Tickets v3 (Waves B–G)

**Status:** READY FOR IMPLEMENTATION
**Author:** rova-planner (Wave A4)
**Date:** 2026-04-25
**Supersedes:** `agent-workspace/archive/P1-tickets-v1-archived-2026-04-25.md`
**Master plan:** `agent-workspace/EXECUTION-PLAN-v3.md`

This file decomposes Waves B through G of the v3 plan. Wave A is already in-flight in `agent-workspace/EXECUTION-PLAN-v3.md` and is not duplicated here.

Each ticket is sized for a single `rova-implementer` run (1–4h of work). Each ticket has: ID, Wave, Owner, Dependencies, Goal, Inputs, Outputs, Shared contracts, Done criteria, Verification command.

---

## Foundation block — locked contracts

**These contracts are authoritative. Tickets reference them by name; they do not redeclare them. The first ticket that produces each contract is named in `Owner` below; downstream tickets `import` from that path.**

### F1. `GoalState` TypedDict — owned by **C1**

Path: `rova-agent/src/rova_agent/agents/state.py`

```python
from typing import TypedDict, Literal, Optional
from datetime import datetime

class ToolCall(TypedDict):
    tool: str            # registered tool name
    args: dict           # validated against tool.args_schema
    action_id: str       # uuid4 for idempotency
    issued_at: str       # iso8601

class ToolOutcome(TypedDict):
    action_id: str
    ok: bool
    value: Optional[dict]   # tool's typed return
    error: Optional[str]
    elapsed_ms: int

class StepRecord(TypedDict):
    step_id: str
    agent: str            # planner|researcher|executor|observer|critic|hitl|learner|coder
    thought: str          # ≤ 200 chars (Karpathy doctrine)
    tool_call: Optional[ToolCall]
    outcome: Optional[ToolOutcome]
    kpi_delta: dict       # single-scalar progress signal per agent
    ts: str

class CopyCard(TypedDict):
    card_id: str
    title: str
    body: str             # the copy-paste content
    destination_url: Optional[str]
    instructions: str
    confirm_action: Literal["i_did_it", "skip", "reject"]
    created_at: str

class GoalState(TypedDict):
    # Identity
    run_id: str
    user_id: str
    goal_prompt: str
    goal_kind: Literal["career", "social", "personal", "other"]

    # Plan
    prereq_spec: dict     # {required:[], accelerator:[], informational:[]}
    plan: list[dict]      # DAG nodes [{id, agent, depends_on:[id], status}]
    current_node_id: Optional[str]

    # Execution
    history: list[StepRecord]
    tick: int
    tick_budget: int      # default 40

    # Outputs
    cards: list[CopyCard]      # HITL composer accumulates here
    skills_requested: list[str] # ids inserted into request_skill events
    learned_patterns: list[dict]

    # Status
    status: Literal["intake", "planning", "running", "awaiting_user", "blocked", "done", "failed"]
    wait_reason: Optional[Literal["intake", "prereq_fix", "approval", "replan_confirm"]]
    wait_ref: Optional[str]
    last_error: Optional[str]
```

`GoalState` is the **only** state type passed between LangGraph nodes. Sub-agents return a partial dict that LangGraph reducer-merges into the canonical state.

### F2. `Tool` and `ToolResult` — owned by **B1**

Path: `rova-agent/src/rova_agent/tools/protocol.py`

```python
from pydantic import BaseModel
from typing import ClassVar, Type, Awaitable

class ToolResult(BaseModel):
    ok: bool
    value: dict | None = None     # tool's structured return; jsonable
    error: str | None = None      # human-readable on failure
    elapsed_ms: int

class Tool(BaseModel):
    """Every tool inherits and sets these as ClassVars + implements invoke."""
    name: ClassVar[str]              # globally unique, snake_case
    description: ClassVar[str]       # ≤ 1 line; surfaced to planner LLM
    args_schema: ClassVar[Type[BaseModel]]
    requires_capability: ClassVar[list[str]] = []  # capability flags this tool needs
    safe_class: ClassVar[Literal["read", "write", "side_effect"]] = "read"

    async def invoke(self, args: BaseModel, *, run_id: str, user_id: str, action_id: str) -> ToolResult: ...
```

All tools are subclasses of `Tool`. Registry (B1) loads them by walking `rova-agent/src/rova_agent/tools/registry/` and registering instances by `name`.

### F3. `BaseExpertAgent` — owned by **C1**

Path: `rova-agent/src/rova_agent/agents/base.py`

```python
from abc import ABC, abstractmethod

class BaseExpertAgent(ABC):
    name: str                              # unique among expert agents
    role: Literal["rova-plan","rova-exec","rova-classify"]   # LLM role per ADR-024
    max_iters: int = 6                     # internal loop cap before yield

    @abstractmethod
    async def run(self, state: GoalState) -> GoalState:
        """Take state, do bounded work, return updated state. No mutation in-place."""
```

Sub-agents are LangGraph subgraphs internally; from the top graph's perspective they are awaitable nodes that receive and return `GoalState`.

### F4. New tool surface (legacy isolation)

The existing `rova-agent/src/rova_agent/tools/` directory contains pre-pivot legacy code (`drafting.py`, `generate_post.py`, `media.py`, `queue.py`, `questions.py`, `search.py`). **The v3 tool registry lives at `rova-agent/src/rova_agent/tools/registry/`** as a clean subpackage; legacy files are not modified or imported from registry code. Legacy files will be removed in Wave F (`F1` strips legacy UI; legacy tool modules removed in F1's matching backend pass).

### F5. API surface consumed by F-wave UI

These endpoints are produced in E-wave + control-plane glue and consumed by F-wave. Each endpoint names its producer ticket.

| Method | Path | Producer | Consumer |
|--------|------|----------|----------|
| `POST` | `/api/goals/intake` | E1 (career) extends pattern | F2, F3 |
| `POST` | `/api/goals/start` | E1 | F2, F3 |
| `GET`  | `/api/goals/[id]` | E1 | F4, F5, F6 |
| `GET`  | `/api/goals/[id]/plan` | E1 | F4 |
| `GET`  | `/api/goals/[id]/cards` | C6 wires; E1 exposes | F5 |
| `POST` | `/api/goals/[id]/cards/[card_id]/confirm` | C6 wires; E1 exposes | F5 |
| `GET`  | `/api/goals/[id]/steps` | E1 | F6 |
| `GET`  | `/api/skills` | C7 wires; E1 exposes | F7 |
| `GET`  | `/api/tools` | B1 exposes | F7 |

All routes use `getAuthUser(request)` (Supabase session) per `rova-security` review surface §1.

### F6. Database tables added in P1 (refers to A3 migration)

A3 (already in-flight) creates `tool_registry`, `skill_library`, `cross_user_skills`, and extends `agent_runs` with `goal_runs_v2` columns. B1, B4, C7, D-wave all read/write these tables. Do not redefine columns inside ticket bodies — read A3's migration.

---

## Wave B — Tool registry + standard tools

**Goal:** Concrete, dispatcher-mediated tools that any expert agent can invoke. Every tool is registered, validated, idempotent, and observable.

**Parallelism:** B1 must finish before B2–B6 (they import the registry). B2–B6 run in parallel. B7 runs after B2–B6.

### T-P1v3-B1 — Tool registry runtime + dispatcher

- **Wave:** B
- **Depends on:** A1 (LiteLLM verified), A3 (migrations), F1+F2+F4
- **Owner agent:** rova-implementer
- **Goal:** Implement the tool registry + dispatcher that loads tool subclasses, validates args via pydantic, enforces idempotency by `(run_id, tick, action_id)`, writes `agent_observations`, and emits Langfuse spans.
- **Inputs:**
  - Read: ADR-020, ADR-022, ADR-024, ADR-028, F1+F2+F4 above.
  - Read code: `rova-agent/src/rova_agent/workflows/idempotency.py`, `rova-agent/src/rova_agent/observability/`.
  - Tables: `agent_observations`, `tool_registry` (A3).
- **Outputs:**
  - `rova-agent/src/rova_agent/tools/protocol.py` — `Tool`, `ToolResult` per F2.
  - `rova-agent/src/rova_agent/tools/registry/__init__.py` — registry singleton + `register()` + `get(name)` + `list()`.
  - `rova-agent/src/rova_agent/tools/dispatcher.py` — `dispatch(name, args_dict, *, run_id, tick, user_id) -> ToolResult` doing: lookup → pydantic validate → idempotency check → invoke → write obs → return.
  - `rova-agent/src/rova_agent/routes/tools.py` — `GET /tools` list endpoint (consumed by F7).
  - `rova-agent/tests/tools/test_registry.py` + `test_dispatcher.py`.
- **Shared contracts:** Produces F2 (`Tool`, `ToolResult`). The dispatcher is the **only** entry point for tool invocation from agents. Direct `tool.invoke(...)` from agent code is a review-blocker.
- **Done criteria:**
  - `Tool` and `ToolResult` exported from `rova_agent.tools.protocol`.
  - Registry auto-loads every `*.py` in `tools/registry/` at import time and asserts unique `name`.
  - Dispatcher rejects unknown tool with `ToolResult(ok=False, error="unknown_tool")`.
  - Idempotent retry: same `action_id` returns cached `ToolResult` without re-invoking.
  - One row written to `agent_observations` per dispatch (tool, args_hash, outcome, elapsed_ms).
  - Langfuse span tagged `rova.tool=<name>`, `rova.run_id=<run_id>`.
  - `GET /tools` returns `[{name, description, args_schema}]`.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/tools/test_registry.py tests/tools/test_dispatcher.py -q && \
  uv run python -c "from rova_agent.tools.registry import list as ls; print(ls())"
  ```

### T-P1v3-B2 — Tools: shell + files

- **Wave:** B
- **Depends on:** B1, ADR-022 (sandbox)
- **Owner agent:** rova-implementer
- **Goal:** Ship four tools — `bash_exec`, `file_read`, `file_write`, `file_edit` — under the registry with sandboxed execution.
- **Inputs:**
  - ADR-022 (DockerSandbox + egress allow-list).
  - Existing `playwright-worker` and Envoy configs in `docker-compose.yml`.
  - F2 (Tool/ToolResult).
- **Outputs:**
  - `rova-agent/src/rova_agent/tools/registry/bash_exec.py`
  - `rova-agent/src/rova_agent/tools/registry/file_read.py`
  - `rova-agent/src/rova_agent/tools/registry/file_write.py`
  - `rova-agent/src/rova_agent/tools/registry/file_edit.py`
  - Per-tool unit tests in `rova-agent/tests/tools/`.
- **Shared contracts (per tool):**
  | Tool | Args | Returns | Safe class |
  |------|------|---------|------------|
  | `bash_exec` | `{cmd: str, timeout_s: int<=120, cwd: str}` | `{stdout, stderr, exit_code, truncated: bool}` | side_effect |
  | `file_read` | `{path: str, max_bytes: int<=1_000_000}` | `{content, bytes_read, truncated}` | read |
  | `file_write` | `{path: str, content: str, mode: "create"\|"overwrite"}` | `{bytes_written}` | write |
  | `file_edit` | `{path: str, old_string: str, new_string: str, replace_all: bool}` | `{replacements: int}` | write |

  All four operate against an **ephemeral DockerSandbox per dispatch** (no host FS). `file_*` tools' `path` is sandbox-relative under `/work`. `bash_exec.cmd` runs with Envoy egress allow-list pulled from `agent_runs.egress_allowlist`.

- **Done criteria:**
  - Each tool registered and discoverable via `registry.list()`.
  - `bash_exec("echo hi")` returns `{stdout:"hi\n", exit_code:0}` end-to-end through DockerSandbox.
  - `file_write` then `file_read` round-trips inside the sandbox.
  - `file_edit` raises `ToolResult(ok=False, error="not_found")` if `old_string` absent.
  - Egress denial test: `bash_exec("curl https://example.com")` returns non-zero exit / blocked.
  - Each tool ≤ 120s wall-clock cap enforced.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/tools/test_bash_exec.py tests/tools/test_file_read.py tests/tools/test_file_write.py tests/tools/test_file_edit.py -q
  ```

### T-P1v3-B3 — Tools: web search + fetch + browse

- **Wave:** B
- **Depends on:** B1, ADR-022, ADR-023
- **Owner agent:** rova-implementer
- **Goal:** Three web tools — `web_search` (DuckDuckGo, no key), `web_fetch` (httpx GET → text/json), `web_browse` (Playwright headless via `playwright-worker`).
- **Inputs:**
  - ADR-023 (browser).
  - Existing `playwright-worker` service in `docker-compose.yml`.
  - DuckDuckGo HTML endpoint (no key).
- **Outputs:**
  - `rova-agent/src/rova_agent/tools/registry/web_search.py`
  - `rova-agent/src/rova_agent/tools/registry/web_fetch.py`
  - `rova-agent/src/rova_agent/tools/registry/web_browse.py`
  - Tests in `rova-agent/tests/tools/`.
- **Shared contracts:**
  | Tool | Args | Returns | Safe class |
  |------|------|---------|------------|
  | `web_search` | `{query: str, max_results: int<=10}` | `{results: [{title, url, snippet}]}` | read |
  | `web_fetch` | `{url: str, max_bytes: int<=2_000_000, expect: "text"\|"json"\|"html"}` | `{status, content, content_type, final_url}` | read |
  | `web_browse` | `{url: str, actions: [{type:"click"\|"type"\|"wait", selector?: str, text?: str, ms?: int}], extract: str}` | `{html, text, screenshot_path?: str}` | side_effect |

  All three respect Envoy egress allow-list; `web_search` adds `duckduckgo.com` to allow-list at registration.

- **Done criteria:**
  - `web_search("python langgraph")` returns ≥ 3 results with titles + urls.
  - `web_fetch("https://example.com")` returns 200 + content.
  - `web_browse` opens `https://example.com`, runs a no-op script, returns rendered text.
  - All three fail closed when target host not in allow-list (`error="egress_denied"`).
  - Tavily upgrade hook documented but not on required path (capability `web_search_tavily` flagged off).
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/tools/test_web_search.py tests/tools/test_web_fetch.py tests/tools/test_web_browse.py -q
  ```

### T-P1v3-B4 — Tools: memory + skill recall

- **Wave:** B
- **Depends on:** B1, A3 (skill_library + pgvector indices), ADR-026, ADR-027
- **Owner agent:** rova-implementer
- **Goal:** Three tools — `memory_search` (pgvector cosine over user_memory_long), `memory_write` (insert with embedding), `skill_recall` (lookup `skill_library` by tag/keyword).
- **Inputs:**
  - ADR-026 (memory tables: `user_memory_long`, `user_memory_short`, embedding column).
  - A3 migration columns for `skill_library`.
  - LiteLLM embedding endpoint (`role=rova-classify`).
- **Outputs:**
  - `rova-agent/src/rova_agent/tools/registry/memory_search.py`
  - `rova-agent/src/rova_agent/tools/registry/memory_write.py`
  - `rova-agent/src/rova_agent/tools/registry/skill_recall.py`
  - `rova-agent/src/rova_agent/memory/embeddings.py` (helper using LiteLLM).
  - Tests in `rova-agent/tests/tools/`.
- **Shared contracts:**
  | Tool | Args | Returns | Safe class |
  |------|------|---------|------------|
  | `memory_search` | `{query: str, k: int<=10, scope: "user"\|"shared"}` | `{matches: [{id, content, score, ts}]}` | read |
  | `memory_write` | `{content: str, tags: [str], scope: "user"}` | `{memory_id}` | write |
  | `skill_recall` | `{intent: str, k: int<=5}` | `{skills: [{id, name, summary, status, scope}]}` (only `status="promoted"` for `scope="shared"`) | read |

  All embeddings via LiteLLM. RLS-scoped on `user_id` for user scope. Shared scope is service-role-only with `status='promoted'` filter (per ADR-027).

- **Done criteria:**
  - `memory_write({content:"foo", tags:["test"]})` then `memory_search({query:"foo"})` returns the row with score > 0.3.
  - RLS verified: user A cannot read user B's memories via the tool.
  - `skill_recall` never returns `status` ∈ {generated, reviewed, deprecated} when `scope="shared"`.
  - Embedding cost logged in `usage_events` with `role="rova-classify"`.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/tools/test_memory_search.py tests/tools/test_memory_write.py tests/tools/test_skill_recall.py -q
  ```

### T-P1v3-B5 — Tools: HITL + outcome + skill request

- **Wave:** B
- **Depends on:** B1, ADR-031 (capability doctrine), existing approval queue (migration 008)
- **Owner agent:** rova-implementer
- **Goal:** Three tools — `ask_user` (insert HITL approval card + LangGraph interrupt), `record_outcome` (write KPI delta + observation), `request_skill` (insert into `skill_requests` event stream for D-wave coder).
- **Inputs:**
  - ADR-031 (copy-payload always emitted).
  - Approval queue tables (migration 008).
  - A3's `goal_runs_v2` extensions for KPI tracking.
- **Outputs:**
  - `rova-agent/src/rova_agent/tools/registry/ask_user.py`
  - `rova-agent/src/rova_agent/tools/registry/record_outcome.py`
  - `rova-agent/src/rova_agent/tools/registry/request_skill.py`
  - `rova-agent/migrations/...` — none new (uses A3 + 008).
  - Inngest event publisher for `skill.requested` event in `rova-agent/src/rova_agent/inngest_events.py`.
- **Shared contracts:**
  | Tool | Args | Returns | Side effect |
  |------|------|---------|-------------|
  | `ask_user` | `{title: str, body: str, destination_url?: str, instructions: str, kind: "copy_card"\|"choice", choices?: [str]}` | `{card_id, status:"awaiting_user"}` | inserts approval row + raises LangGraph `interrupt(reason="approval", ref=card_id)` |
  | `record_outcome` | `{node_id: str, kpi_name: str, kpi_value: float, summary: str}` | `{outcome_id}` | writes `agent_observations` row + updates `agent_runs.goal_metric` |
  | `request_skill` | `{name: str, intent: str, example_args: dict, example_return: dict}` | `{request_id}` | publishes `skill.requested` Inngest event consumed by D1 |

  **`request_skill` event payload (locked — D-wave consumes verbatim):**
  ```json
  {
    "request_id": "uuid",
    "run_id": "uuid",
    "user_id": "uuid",
    "name": "snake_case_tool_name",
    "intent": "<= 200 chars description of what tool should do",
    "example_args": { "...": "..." },
    "example_return": { "...": "..." },
    "ts": "iso8601"
  }
  ```

- **Done criteria:**
  - `ask_user` inserts an approval row with `copy_payload` populated (ADR-031 hard rule).
  - `record_outcome` updates `agent_runs.goal_metric` in same txn as observation write.
  - `request_skill` publishes Inngest event observable via `inngest-dev-server` UI.
  - LangGraph subgraph using `ask_user` correctly pauses (state.status="awaiting_user") and resumes on confirm.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/tools/test_ask_user.py tests/tools/test_record_outcome.py tests/tools/test_request_skill.py -q
  ```

### T-P1v3-B6 — Tools: git + GitHub PR

- **Wave:** B
- **Depends on:** B1, ADR-022 (egress)
- **Owner agent:** rova-implementer
- **Goal:** Three tools — `git_branch`, `git_commit`, `gh_pr_create` — limited to a sandbox-scoped scratch repo for D-wave self-PR loop.
- **Inputs:**
  - PyGithub (latest stable, pinned in VERSIONS.md).
  - `gh` CLI in DockerSandbox image.
  - `GITHUB_TOKEN` env (scoped to `repo` minimum, auto-rotated).
- **Outputs:**
  - `rova-agent/src/rova_agent/tools/registry/git_branch.py`
  - `rova-agent/src/rova_agent/tools/registry/git_commit.py`
  - `rova-agent/src/rova_agent/tools/registry/gh_pr_create.py`
  - Tests in `rova-agent/tests/tools/` (use a fixture repo, do not hit live GitHub on CI).
- **Shared contracts:**
  | Tool | Args | Returns | Safe class |
  |------|------|---------|------------|
  | `git_branch` | `{repo_path: str, branch: str, from_ref: str = "main"}` | `{branch, head_sha}` | write |
  | `git_commit` | `{repo_path: str, message: str, paths: [str]}` | `{commit_sha}` | write |
  | `gh_pr_create` | `{repo_path: str, title: str, body: str, base: str = "main"}` | `{pr_number, pr_url}` | side_effect |

  `gh_pr_create` requires capability flag `github_self_pr` (off by default; enabled in D-wave wiring). Token never logged. Token scope verified at startup (must NOT include `delete_repo`, `admin:org`).

- **Done criteria:**
  - All three tools work against a fixture local git repo (CI-friendly).
  - `gh_pr_create` works end-to-end against a real test repo when `GITHUB_TOKEN` provided in dev (skipped in CI without token).
  - Token never appears in `agent_observations.args` or Langfuse traces (redacted at dispatcher).
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/tools/test_git_branch.py tests/tools/test_git_commit.py tests/tools/test_gh_pr_create.py -q
  ```

### T-P1v3-B7 — Security review of B2–B6

- **Wave:** B
- **Depends on:** B2, B3, B4, B5, B6
- **Owner agent:** rova-security
- **Goal:** Review B2–B6 implementations for sandbox escape, RLS bypass, secret leak, egress bypass, idempotency holes.
- **Inputs:**
  - All tool source files in `rova-agent/src/rova_agent/tools/registry/`.
  - Dispatcher in `rova-agent/src/rova_agent/tools/dispatcher.py`.
  - `rova-security` review surface (agent config).
- **Outputs:**
  - `agent-workspace/02-outputs/security-2026-04-XX-B-wave.md` per `20-protocols.md §6`.
- **Shared contracts:** N/A (review only).
- **Done criteria:**
  - Findings table (severity, file:line, fix).
  - Approved-surfaces table.
  - Untested-surfaces table with reasons.
  - Critical findings blocking merge listed at top.
  - Specific checks signed off:
    - `bash_exec` cannot read host FS or env.
    - `file_*` tools are jailed to sandbox `/work`.
    - `web_*` tools respect Envoy allow-list.
    - `memory_*` tools enforce RLS (test as user A reading user B's row → denied).
    - `gh_pr_create` token never in traces, never broader than `repo` scope.
- **Verification command:**
  ```bash
  test -f agent-workspace/02-outputs/security-2026-04-*-B-wave.md && \
  grep -E "^## Critical|^## Findings" agent-workspace/02-outputs/security-2026-04-*-B-wave.md
  ```

---

## Wave C — Expert agents wired

**Goal:** LangGraph subgraphs implementing the eight expert-agent roles, with the top graph wiring planner → executor → observer loop. Each subclasses `BaseExpertAgent` and consumes `GoalState`.

**Parallelism:** C1 must finish before C2–C7. C2 must finish before C3–C7 (planner produces the plan they execute). C3, C4, C5 can run in parallel after C2. C6 and C7 run after C5.

### T-P1v3-C1 — LangGraph state graph + foundation types

- **Wave:** C
- **Depends on:** B1 (registry), B5 (HITL/interrupt)
- **Owner agent:** rova-implementer
- **Goal:** Author the `GoalState` TypedDict (F1), `BaseExpertAgent` ABC (F3), and the top-level LangGraph state graph that routes intake → planner → (executor ↔ observer ↔ critic) → done with HITL interrupts.
- **Inputs:**
  - ADR-020 (LangGraph + deepagents).
  - F1, F3 above.
  - Existing checkpointer migration 025.
  - Existing `rova-agent/src/rova_agent/workflows/smoke_goal.py` (pattern reference; do NOT modify).
- **Outputs:**
  - `rova-agent/src/rova_agent/agents/state.py` — `GoalState` and the typed sub-records.
  - `rova-agent/src/rova_agent/agents/base.py` — `BaseExpertAgent`.
  - `rova-agent/src/rova_agent/agents/graph.py` — top-level `build_graph() -> CompiledGraph` returning a graph with nodes for each expert agent, conditional edges by `state.status`, and `interrupt()` hooks for the four reasons (intake|prereq_fix|approval|replan_confirm).
  - `rova-agent/src/rova_agent/agents/__init__.py` exports.
  - `rova-agent/tests/agents/test_graph_smoke.py` — instantiates graph, runs one tick with stub agents, checks state transitions.
- **Shared contracts:** Produces F1 and F3. The top graph never invokes tools directly — only sub-agents do, via the dispatcher.
- **Done criteria:**
  - `GoalState` and `BaseExpertAgent` importable.
  - `build_graph()` returns a compiled LangGraph with checkpointer pointing at Supabase Postgres `langgraph` schema.
  - Smoke test: pass a fake `GoalState` with a stub planner that emits one node, executor stub returns ok, observer stub marks done → final `state.status == "done"`.
  - Interrupt fires correctly when stub planner sets `wait_reason="intake"` and resumes from checkpoint.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/agents/test_graph_smoke.py -q && \
  uv run python -c "from rova_agent.agents.graph import build_graph; g = build_graph(); print('compiled:', bool(g))"
  ```

### T-P1v3-C2 — Planner expert agent

- **Wave:** C
- **Depends on:** C1
- **Owner agent:** rova-implementer
- **Goal:** Produce the Planner subgraph that takes a goal prompt + intake answers and emits a plan DAG into `state.plan`. Uses LiteLLM `role=rova-plan`.
- **Inputs:**
  - ADR-020 (Plan-and-Execute pattern).
  - ADR-031 (capability doctrine — must classify prereqs into required/accelerator/informational).
  - F1 (state shape).
- **Outputs:**
  - `rova-agent/src/rova_agent/agents/planner.py` — `class Planner(BaseExpertAgent)`.
  - `rova-agent/prompts/planner.v1.md` — prompt versioned per ADR-027.
  - `rova-agent/tests/agents/test_planner.py`.
- **Shared contracts:**
  - `state.prereq_spec = {"required":[...], "accelerator":[...], "informational":[...]}` shape locked.
  - `state.plan = [{"id":"n1","agent":"researcher","intent":"...","depends_on":[],"status":"pending"}, ...]`.
  - Plan nodes' `agent` ∈ {researcher, executor, observer, critic, hitl_composer, learner, coder}.
  - Plan length: 4–20 nodes for v1.
- **Done criteria:**
  - Given `goal_prompt="Get me 10 qualified job leads as copy-paste cards"`, planner emits ≥ 1 `researcher` node, ≥ 1 `executor` node, ≥ 1 `hitl_composer` node, ≥ 1 `observer` node.
  - `prereq_spec.required` includes resume + roles + geography for career goal.
  - Planner returns within `max_iters=3` LLM calls.
  - Costs logged in `usage_events` with `role="rova-plan"`.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/agents/test_planner.py -q
  ```

### T-P1v3-C3 — Researcher expert agent

- **Wave:** C
- **Depends on:** C1, B3 (web tools), B4 (memory)
- **Owner agent:** rova-implementer
- **Goal:** Researcher subgraph that consumes a research-shaped node from the plan and produces a structured findings dict appended to state. Uses `web_search` + `web_fetch` + `web_browse` + `memory_search`.
- **Inputs:**
  - F1.
  - B3, B4 tool registrations.
- **Outputs:**
  - `rova-agent/src/rova_agent/agents/researcher.py`.
  - `rova-agent/prompts/researcher.v1.md`.
  - `rova-agent/tests/agents/test_researcher.py`.
- **Shared contracts:**
  - Researcher writes results into `state.history[*].outcome.value.findings = [{topic, sources:[url], summary}]`.
  - Each researcher run bounded to ≤ 8 tool calls, ≤ 4 LLM calls.
- **Done criteria:**
  - Smoke test: node `intent="find 3 software engineer job postings in Bangalore"` → findings list with ≥ 1 url + summary.
  - Memory writes for any cited source via `memory_write` (so subsequent runs benefit).
  - Failure mode: when all `web_*` calls fail, researcher returns `outcome.ok=False` with reason; does not crash graph.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/agents/test_researcher.py -q
  ```

### T-P1v3-C4 — Executor expert agent

- **Wave:** C
- **Depends on:** C1, all of B
- **Owner agent:** rova-implementer
- **Goal:** Executor subgraph that takes an executor node from the plan, picks the right tool (LLM-routed by `intent` + tool descriptions from registry), invokes via dispatcher, retries on transient failure (2 retries with exponential backoff), records outcome.
- **Inputs:**
  - F1.
  - B1 dispatcher.
  - Tool descriptions from `registry.list()`.
- **Outputs:**
  - `rova-agent/src/rova_agent/agents/executor.py`.
  - `rova-agent/prompts/executor.v1.md`.
  - `rova-agent/tests/agents/test_executor.py`.
- **Shared contracts:**
  - Executor writes `StepRecord` with both `tool_call` and `outcome` populated to `state.history`.
  - Retry policy: `transient` errors (network, 429, 5xx) → 2 retries with 1s, 4s backoff. `permanent` (validation, 400, egress_denied) → no retry.
  - Tick budget: each executor invocation = 1 tick; cap 40 ticks per goal (per Karpathy doctrine in F1).
- **Done criteria:**
  - Smoke test: node `intent="search the web for 'langgraph latest version'"` → executor selects `web_search`, dispatches, writes outcome.
  - Forced 5xx fixture triggers 2 retries then succeeds.
  - Forced 400 fixture is non-retried.
  - Tick counter increments on each invocation; budget exceeded → `state.status="blocked"`, `wait_reason="replan_confirm"`.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/agents/test_executor.py -q
  ```

### T-P1v3-C5 — Observer + Critic agents

- **Wave:** C
- **Depends on:** C1, C2 (plan structure), C4 (outcomes to observe)
- **Owner agent:** rova-implementer
- **Goal:** Two agents bundled (they share the success/failure decision logic). Observer parses the latest outcome, computes a single-scalar KPI delta, and decides progress/regression (per Karpathy doctrine — discard on regression). Critic re-plans when observer reports failure.
- **Inputs:**
  - F1.
  - `agent-workspace/05-research/karpathy-doctrine.md`.
- **Outputs:**
  - `rova-agent/src/rova_agent/agents/observer.py`.
  - `rova-agent/src/rova_agent/agents/critic.py`.
  - `rova-agent/prompts/observer.v1.md`, `rova-agent/prompts/critic.v1.md`.
  - `rova-agent/tests/agents/test_observer.py`, `test_critic.py`.
- **Shared contracts:**
  - Observer mutates `state.plan[node].status` → `done` | `failed` | `partial`.
  - Observer emits `state.history[-1].kpi_delta = {<kpi_name>: <float>}`.
  - On regression (kpi_delta ≤ 0 for 2 consecutive ticks on the same node), observer flags `discard_branch=True` so Critic re-plans without this branch.
  - Critic produces a patched `state.plan` with new nodes appended; never mutates done nodes.
- **Done criteria:**
  - Observer correctly marks a successful `web_search` outcome as `done`.
  - Observer correctly flags an empty-result outcome as `partial` and increments a regression counter.
  - Critic, on `discard_branch=True`, appends ≥ 1 new node and updates `current_node_id`.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/agents/test_observer.py tests/agents/test_critic.py -q
  ```

### T-P1v3-C6 — HITL-Composer expert agent

- **Wave:** C
- **Depends on:** C1, B5 (`ask_user`)
- **Owner agent:** rova-implementer
- **Goal:** HITL-Composer takes a unit of agent-generated outbound content (job lead, post draft, itinerary day) + a destination url + per-platform instructions and produces a `CopyCard` (F1). Inserts via `ask_user`. This is the v1 acceptance bar — copy-paste cards.
- **Inputs:**
  - F1 (`CopyCard`).
  - ADR-031 (copy-payload always emitted).
  - Approval queue tables.
- **Outputs:**
  - `rova-agent/src/rova_agent/agents/hitl_composer.py`.
  - `rova-agent/prompts/hitl_composer.v1.md`.
  - Next.js routes `app/src/app/api/goals/[id]/cards/route.ts` (GET list) and `app/src/app/api/goals/[id]/cards/[card_id]/confirm/route.ts` (POST confirm).
  - `rova-agent/tests/agents/test_hitl_composer.py`.
- **Shared contracts:**
  - `state.cards` populated with `CopyCard` items (F1).
  - API: `GET /api/goals/[id]/cards` → `{cards: CopyCard[], pending_count: int}`.
  - API: `POST /api/goals/[id]/cards/[card_id]/confirm` body `{action:"i_did_it"|"skip"|"reject"}` → triggers LangGraph resume.
  - Card body length: 50–4000 chars; instructions length: ≤ 500 chars.
- **Done criteria:**
  - Smoke: passing a node with intent `"compose copy-paste card for job application X"` results in one card inserted into approval queue + `state.cards` array.
  - Card has populated `body`, `destination_url`, `instructions`, `confirm_action`.
  - `POST /confirm` resumes the run from checkpoint and clears `wait_reason`.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/agents/test_hitl_composer.py -q && \
  cd ../app && npm run build
  ```

### T-P1v3-C7 — Learner expert agent

- **Wave:** C
- **Depends on:** C1, C5 (observer outcomes), B4 (memory_write), A3 (skill_library)
- **Owner agent:** rova-implementer
- **Goal:** Post-tick (and post-goal) Learner extracts successful action sequences from `state.history` and writes them to `skill_library` with `status="generated"` (per ADR-027). Auto-promote logic (≥3 concordant from distinct users + PII scrub + moderator LLM) deferred to P2 — Learner only generates, does not promote.
- **Inputs:**
  - ADR-027 (skill registry).
  - A3 `skill_library` columns.
  - `agent-workspace/05-research/skill-library-systems.md`.
- **Outputs:**
  - `rova-agent/src/rova_agent/agents/learner.py`.
  - `rova-agent/prompts/learner.v1.md`.
  - `rova-agent/tests/agents/test_learner.py`.
  - Next.js route `app/src/app/api/skills/route.ts` (GET list, scoped to user + promoted-shared).
- **Shared contracts:**
  - Learner writes rows to `skill_library` with `status='generated'`, `scope='user'`, `pattern` jsonb describing the action sequence.
  - `GET /api/skills` returns `{skills: [{id, name, summary, status, scope, last_used_at}]}`.
  - Learner is invoked at end of every successful node (lightweight pass) and at goal-done (full extraction pass).
- **Done criteria:**
  - After a successful smoke goal, ≥ 1 row appears in `skill_library` with `status='generated'`.
  - User A's generated skills not visible to user B (RLS).
  - `GET /api/skills` returns the row for user A.
  - Learner never auto-promotes (status changes are manual / P2 work).
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/agents/test_learner.py -q
  ```

---

## Wave D — Self-PR loop

**Goal:** When the agent hits a missing capability, a Coder sub-agent writes the tool, runs tests, opens a PR. This is Rova's killer differentiator — the engine extends itself.

**Sequence:** D1 → D2 → D3 → D4. D5 review at end.

### T-P1v3-D1 — `request_skill` event consumer + Coder sub-agent scaffold

- **Wave:** D
- **Depends on:** B5 (`request_skill` publishes), B6 (git/gh tools), C1 (BaseExpertAgent)
- **Owner agent:** rova-implementer
- **Goal:** Inngest consumer that listens for `skill.requested` events from B5 and instantiates a Coder sub-agent (LangGraph subgraph subclass of `BaseExpertAgent`).
- **Inputs:**
  - B5 event shape (locked).
  - ADR-020 (LangGraph + deepagents — Coder is a deepagents-style code-writing sub-agent).
  - Open question (D-wave): Coder runtime can be either (a) LangGraph subgraph or (b) Claude Agent SDK call. Default = (a) LangGraph subgraph for consistency. Implementer may spike (b) for ≤ 30 min if they hit a wall on (a), and document the choice in `progress.md`.
- **Outputs:**
  - `rova-agent/src/rova_agent/agents/coder.py` — `class Coder(BaseExpertAgent)`.
  - `rova-agent/src/rova_agent/inngest_handlers/skill_requested.py` — Inngest function consuming `skill.requested`.
  - `rova-agent/prompts/coder.v1.md`.
  - `rova-agent/tests/agents/test_coder_scaffold.py`.
- **Shared contracts:**
  - Coder consumes the `request_skill` event payload (B5) verbatim.
  - Coder's input is `{request_id, name, intent, example_args, example_return}`. Its output is a tuple `(branch_name, pr_number, test_log)`.
  - Coder runs in a DockerSandbox with the tool repo cloned at `/work` and full Python toolchain available.
- **Done criteria:**
  - Inngest event with valid payload triggers the function.
  - Coder instantiates and produces a plan: read intent → draft tool file path → draft tool body → draft pytest → run pytest in sandbox → on green: commit + PR.
  - On scaffold-only test (no real LLM call to write code), Coder reaches the "draft" stage and exits cleanly.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/agents/test_coder_scaffold.py -q
  ```

### T-P1v3-D2 — Coder writes Python tool + pytest + runs locally

- **Wave:** D
- **Depends on:** D1, B2 (`bash_exec`, `file_write`)
- **Owner agent:** rova-implementer
- **Goal:** Coder uses `file_write` to create the tool file at `rova-agent/src/rova_agent/tools/registry/<name>.py` and a matching `tests/tools/test_<name>.py`, then `bash_exec` to run `uv run pytest tests/tools/test_<name>.py -q` in the sandbox.
- **Inputs:**
  - F2 (`Tool`/`ToolResult` template).
  - Existing tools in `tools/registry/` as exemplars.
- **Outputs:**
  - Updates to `rova-agent/src/rova_agent/agents/coder.py` (the actual write+test loop).
  - `rova-agent/src/rova_agent/agents/coder_templates.py` — Jinja or f-string templates for the tool file + test file.
  - `rova-agent/tests/agents/test_coder_writes.py` — uses a mocked LLM that returns a deterministic tool spec, verifies file is written and test passes.
- **Shared contracts:**
  - Tool name pattern: snake_case, ≤ 32 chars, must match `request_skill.name`.
  - Test file must import the new tool and call it with `example_args`, asserting `ToolResult.ok == True` and value matches `example_return` shape.
  - Coder retry budget: 3 attempts to fix a failing test (per `20-protocols.md §2`). After 3, mark request as `coder_stuck`, do NOT open PR, write `agent-workspace/02-outputs/coder-stuck-<request_id>.md`.
- **Done criteria:**
  - Synthetic request `{name:"add_two_numbers", intent:"sum two ints", example_args:{a:1,b:2}, example_return:{sum:3}}` produces a working tool file + green test.
  - Failing-spec request (one designed to fail tests) hits 3-attempt limit and writes the stuck file.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/agents/test_coder_writes.py -q
  ```

### T-P1v3-D3 — Coder branch + commit + PR

- **Wave:** D
- **Depends on:** D2, B6 (git + gh)
- **Owner agent:** rova-implementer
- **Goal:** On green tests, Coder uses `git_branch` (`auto/skill-<request_id>`), `git_commit` (single commit with the tool + test), and `gh_pr_create` with structured body.
- **Inputs:**
  - B6 tool contracts.
  - Repo write permissions (capability `github_self_pr` enabled in env).
- **Outputs:**
  - Updates to `rova-agent/src/rova_agent/agents/coder.py`.
  - `rova-agent/src/rova_agent/agents/coder_pr_template.py` — PR body template (lists request_id, intent, example_args/return, test log link).
  - `rova-agent/tests/agents/test_coder_pr.py`.
- **Shared contracts:**
  - Branch name: `auto/skill-<short-request-id>` (e.g. `auto/skill-7c3f`).
  - Commit message: `coder(auto): add skill <name> per request <request_id>`.
  - PR title: `[auto-skill] <name>: <intent>` (≤ 72 chars truncated).
  - PR body: structured markdown with `## Request`, `## Tool`, `## Tests` sections.
- **Done criteria:**
  - In a fixture local repo (no GitHub), Coder creates branch + commit and emits `pr_url=None` with `pr_skipped_reason="no_github_token"`.
  - In a dev environment with `GITHUB_TOKEN`, Coder reaches `gh pr create` and returns a PR url.
  - PR body contains all required sections.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/agents/test_coder_pr.py -q && \
  git branch --list 'auto/skill-*' | head
  ```

### T-P1v3-D4 — Tool registry hot-reload on PR merge

- **Wave:** D
- **Depends on:** B1 (registry), D3
- **Owner agent:** rova-implementer
- **Goal:** When a PR with branch `auto/skill-*` is merged to main, the registry hot-reloads to pick up the new tool. For v1 this is a manual SIGHUP / restart trigger; full GitHub-webhook-driven reload deferred to P2 (documented in ADR-027 follow-up).
- **Inputs:**
  - B1 registry.
  - GitHub webhook receiver (existing or new minimal one).
- **Outputs:**
  - `rova-agent/src/rova_agent/tools/registry/__init__.py` extended with `reload()` function.
  - `rova-agent/src/rova_agent/routes/admin.py` — `POST /admin/tools/reload` (auth: service-role token only).
  - `rova-agent/tests/tools/test_registry_reload.py`.
  - `agent-workspace/06-playbooks/tool-hot-reload.md` — operator instructions.
- **Shared contracts:**
  - `POST /admin/tools/reload` returns `{added:[name], removed:[name], total:int}`.
  - Reload is idempotent.
- **Done criteria:**
  - Add a tool file at runtime, call `POST /admin/tools/reload` with service-role token, confirm `added` array contains the new tool name.
  - Removing a tool file then reloading reports it in `removed`.
  - Endpoint rejects non-service-role tokens with 401.
- **Verification command:**
  ```bash
  cd rova-agent && uv run pytest tests/tools/test_registry_reload.py -q
  ```

### T-P1v3-D5 — Security review of D1–D4

- **Wave:** D
- **Depends on:** D1, D2, D3, D4
- **Owner agent:** rova-security
- **Goal:** Review self-PR loop for token scope abuse, branch-protection bypass, sandbox escape via Coder-written code, hot-reload abuse, supply-chain risks (Coder's chosen imports).
- **Inputs:**
  - D1–D4 source files.
  - GitHub token scope.
  - Branch protection rules on `main`.
- **Outputs:**
  - `agent-workspace/02-outputs/security-2026-04-XX-D-wave.md`.
- **Shared contracts:** N/A.
- **Done criteria:**
  - Sign-off on: (a) Coder cannot push to `main`, (b) Coder cannot import arbitrary network-active code without going through dispatcher, (c) hot-reload endpoint is locked to service role, (d) PR body never contains secrets, (e) Coder's pytest cannot escape the sandbox.
  - Critical findings listed; planner approves or implementer fixes before E-wave.
- **Verification command:**
  ```bash
  test -f agent-workspace/02-outputs/security-2026-04-*-D-wave.md
  ```

---

## Wave E — Backend E2E

**Goal:** Three real goals fired through the API. Capture traces. Find gaps. Fix them. ≥ 2/3 reach a meaningful copy-paste milestone. Self-PR loop fires ≥ once.

**Sequence:** E1, E2, E3 in parallel; E4 after.

### T-P1v3-E1 — Career goal end-to-end

- **Wave:** E
- **Depends on:** all of B + C + D
- **Owner agent:** rova-implementer
- **Goal:** Fire the career goal `"Get me 10 qualified job leads + tailored cover letters as copy-paste cards"` through the production API. Capture full Langfuse trace. Verify ≥ 5 copy cards reach the approval queue.
- **Inputs:**
  - All wave B+C+D outputs.
  - Reference resume fixture in `rova-agent/tests/fixtures/resume.txt`.
  - LiteLLM with at least one provider key.
- **Outputs:**
  - `rova-agent/src/rova_agent/routes/goals.py` — `POST /api/goals/intake`, `POST /api/goals/start`, `GET /api/goals/[id]`, `GET /api/goals/[id]/plan`, `GET /api/goals/[id]/steps` per F5.
  - Next.js mirror routes in `app/src/app/api/goals/...` proxying to `rova-agent` with auth.
  - `rova-agent/tests/e2e/test_career_goal.py` — full flow test.
  - `agent-workspace/02-outputs/T-P1v3-E1/trace.md` — Langfuse trace url + screenshot of cards.
- **Shared contracts:** Produces the API surface in F5.
- **Done criteria:**
  - `POST /api/goals/intake {goal_prompt}` returns `prereq_spec` with required containing resume + roles + geography.
  - `POST /api/goals/start` with required values creates a run and triggers planning.
  - After ≤ 5 minutes wall-clock, ≥ 5 copy cards in `GET /api/goals/[id]/cards` with `body` containing tailored cover letter text.
  - Each card has `destination_url` pointing to a real job listing the researcher found.
  - Langfuse trace shows planner → researcher → executor (web_search/fetch/browse) → hitl_composer chain.
  - `usage_events` rows with `role` ∈ {rova-plan, rova-exec, rova-classify}.
- **Verification command:**
  ```bash
  ./scripts/run-user-flow.sh --goal career
  ```

### T-P1v3-E2 — Social goal end-to-end

- **Wave:** E
- **Depends on:** all of B + C + D
- **Owner agent:** rova-implementer
- **Goal:** Fire `"Grow my LinkedIn audience: weekly content plan + draft posts as copy-paste cards"`. Verify ≥ 5 cards (1 plan + 4 weekly posts).
- **Inputs:**
  - Same as E1.
  - Optional: existing user posts in memory (none required for v1).
- **Outputs:**
  - Reuses E1's API routes.
  - `rova-agent/tests/e2e/test_social_goal.py`.
  - `agent-workspace/02-outputs/T-P1v3-E2/trace.md`.
- **Shared contracts:** Same API surface.
- **Done criteria:**
  - Goal classified `goal_kind="social"`.
  - Plan includes a `researcher` node (audience/topic discovery), a series of `hitl_composer` nodes (one per draft post).
  - ≥ 5 cards: 1 weekly plan card + ≥ 4 individual post cards.
  - Each post card body is 100–1500 chars (LinkedIn-shaped).
  - No platform integration required to complete (capability doctrine).
- **Verification command:**
  ```bash
  ./scripts/run-user-flow.sh --goal social
  ```

### T-P1v3-E3 — Personal/Tokyo goal end-to-end

- **Wave:** E
- **Depends on:** all of B + C + D
- **Owner agent:** rova-implementer
- **Goal:** Fire `"Plan a 2-week trip to Tokyo under $3,000 with day-by-day itinerary"`. Verify a coherent itinerary card.
- **Inputs:**
  - Same as E1.
- **Outputs:**
  - Reuses E1's API routes.
  - `rova-agent/tests/e2e/test_personal_goal.py`.
  - `agent-workspace/02-outputs/T-P1v3-E3/trace.md`.
- **Shared contracts:** Same API surface.
- **Done criteria:**
  - Goal classified `goal_kind="personal"`.
  - Plan includes researcher (flights, hotels, activities), executor with `web_search`/`web_fetch`, hitl_composer.
  - ≥ 1 card containing a 14-day itinerary with named activities + cost estimates summing to ≤ $3,000.
  - Card body is 1000–4000 chars.
- **Verification command:**
  ```bash
  ./scripts/run-user-flow.sh --goal tokyo
  ```

### T-P1v3-E4 — Fix gaps surfaced by E1–E3

- **Wave:** E
- **Depends on:** E1, E2, E3
- **Owner agent:** rova-implementer
- **Goal:** Triage failures from E1/E2/E3 traces. Patch the smallest set of bugs to get ≥ 2/3 to a meaningful milestone. Confirm self-PR loop fired ≥ once during the runs (or trigger a synthetic one).
- **Inputs:**
  - Traces from E1, E2, E3 trace.md files.
  - `agent-workspace/02-outputs/coder-stuck-*.md` if any.
- **Outputs:**
  - Patches across `rova-agent/` as needed (no architectural changes — bug fixes only).
  - `agent-workspace/02-outputs/T-P1v3-E4/gap-report.md` — what failed, what was fixed, what is parked.
  - If self-PR did not fire naturally, a synthetic `request_skill` test in `rova-agent/tests/e2e/test_synthetic_skill_request.py`.
- **Shared contracts:** No new contracts.
- **Done criteria:**
  - Re-run ≥ 2 of {E1, E2, E3} and they produce ≥ 5 cards each.
  - At least one self-PR opened (real or synthetic), captured by branch listing.
  - Gap report enumerates parked issues with severity for P2 backlog.
- **Verification command:**
  ```bash
  ./scripts/run-user-flow.sh --goal career && \
  ./scripts/run-user-flow.sh --goal social && \
  git branch --list 'auto/skill-*' | head -1
  ```

---

## Wave F — Frontend rebuild

**Goal:** Strip pre-pivot UI (analytics, compose, posts, queue, outreach, etc.). Build the v1 product surfaces on top of the API from E-wave. All routes use Supabase auth.

**Sequence:** F1 first (clears the deck). F2–F7 in parallel after F1.

### T-P1v3-F1 — Strip pre-pivot routes + legacy backend tools

- **Wave:** F
- **Depends on:** E1 (so the new API exists before legacy is removed)
- **Owner agent:** rova-implementer
- **Goal:** Delete pre-pivot Next.js routes and the legacy tool modules in `rova-agent/src/rova_agent/tools/` (the files outside `tools/registry/` and `tools/protocol.py`/`tools/dispatcher.py`).
- **Inputs:**
  - Existing `app/src/app/dashboard/**`, `app/src/app/api/**`, anything Zernio-shaped.
  - F4 (legacy isolation note).
  - Existing route map in `app/src/app/`.
- **Outputs:**
  - Deletions:
    - `app/src/app/dashboard/analytics/`, `compose/`, `posts/`, `queue/`, `outreach/` and corresponding API routes.
    - `rova-agent/src/rova_agent/tools/drafting.py`, `generate_post.py`, `media.py`, `queue.py`, `questions.py`, `search.py`, `budgets.py`, `common.py` (if not imported by registry tools), `guardrails_shim.py`, `observations.py`, `types.py` — keep only `protocol.py`, `dispatcher.py`, `registry/`, and `__init__.py` (rewritten).
  - `rova-agent/src/rova_agent/tools/__init__.py` rewritten to re-export only the v3 surface.
  - Updated `app/src/app/page.tsx` landing redirected to `/goalrunner/`.
  - All imports of deleted modules across the repo cleaned up.
- **Shared contracts:** N/A.
- **Done criteria:**
  - `cd app && npm run build` passes.
  - `cd rova-agent && uv run pytest -q` passes.
  - `grep -r "from rova_agent.tools.drafting\|generate_post\|tools.queue" rova-agent/src` returns nothing.
  - `app/src/app/dashboard/analytics/page.tsx` does not exist.
- **Verification command:**
  ```bash
  cd app && npm run build && cd ../rova-agent && uv run pytest -q
  ```

### T-P1v3-F2 — Goal intake UI: Career mode

- **Wave:** F
- **Depends on:** F1, E1 (API surface)
- **Owner agent:** rova-implementer
- **Goal:** `/goalrunner/career/new` page: career-shaped intake (resume upload, target roles, geography, weekly send budget, optional career story).
- **Inputs:**
  - F5 API surface.
  - Existing Tailwind/shadcn patterns in `app/`.
  - ADR-031 (capability doctrine — accelerator cards dismissable, never blocking).
- **Outputs:**
  - `app/src/app/goalrunner/career/new/page.tsx` + components in `app/src/app/goalrunner/career/_components/`.
  - `app/src/app/api/goals/intake/route.ts` proxy if not already in E1.
  - Test in `app/tests/e2e/career-intake.spec.ts` (Playwright).
- **Shared contracts:** Consumes `POST /api/goals/intake` and `POST /api/goals/start` from F5.
- **Done criteria:**
  - Page renders, form validates required fields.
  - Resume file upload works (uploads to Supabase Storage).
  - Submit creates a run and redirects to `/goalrunner/goals/[id]`.
  - Accelerator cards appear after intake submit (if any) and are dismissable.
  - Auth: page wrapped in Supabase session check; unauth → `/login`.
- **Verification command:**
  ```bash
  cd app && npm run build && npm run lint && \
  curl -f -o /dev/null http://localhost:3000/goalrunner/career/new
  ```

### T-P1v3-F3 — Goal intake UI: Social-growth mode

- **Wave:** F
- **Depends on:** F1, E1
- **Owner agent:** rova-implementer
- **Goal:** `/goalrunner/social/new` page: social-shaped intake (platform target — LinkedIn default for v1, niche, audience size, weekly cadence).
- **Inputs:** Same as F2.
- **Outputs:**
  - `app/src/app/goalrunner/social/new/page.tsx` + components.
  - Test in `app/tests/e2e/social-intake.spec.ts`.
- **Shared contracts:** Consumes same intake API.
- **Done criteria:**
  - Page renders, form validates.
  - Platform field defaulted to LinkedIn; "Connect LinkedIn" appears as accelerator card (dismissable).
  - Submit creates a run and redirects.
- **Verification command:**
  ```bash
  cd app && npm run build && \
  curl -f -o /dev/null http://localhost:3000/goalrunner/social/new
  ```

### T-P1v3-F4 — Plan view (DAG visualization)

- **Wave:** F
- **Depends on:** F1, E1 (`GET /api/goals/[id]/plan`)
- **Owner agent:** rova-implementer
- **Goal:** `/goalrunner/goals/[id]/plan` shows the DAG from `state.plan` as a node-edge visual with status colors.
- **Inputs:**
  - F5 API.
  - OSS lib pinned latest stable: `reactflow` (or `@xyflow/react`).
- **Outputs:**
  - `app/src/app/goalrunner/goals/[id]/plan/page.tsx`.
  - `app/src/app/goalrunner/goals/[id]/_components/plan-graph.tsx`.
  - Test: `app/tests/e2e/plan-view.spec.ts`.
- **Shared contracts:** Consumes `GET /api/goals/[id]/plan`.
- **Done criteria:**
  - DAG renders with nodes labeled by `agent` + `intent` (truncated).
  - Status colors: pending=gray, running=blue, done=green, failed=red, partial=amber.
  - Realtime: subscribes to Supabase channel for plan updates and re-renders.
- **Verification command:**
  ```bash
  cd app && npm run build && \
  curl -f -o /dev/null http://localhost:3000/goalrunner/goals/test-id/plan
  ```

### T-P1v3-F5 — HITL queue + copy-paste action cards

- **Wave:** F
- **Depends on:** F1, E1 (`GET /api/goals/[id]/cards`, `POST .../confirm`), C6
- **Owner agent:** rova-implementer
- **Goal:** `/goalrunner/goals/[id]/cards` page renders the approval queue with full copy bodies, copy buttons, "I sent it" / "Skip" / "Reject" actions.
- **Inputs:**
  - F5 API.
  - ADR-031 (copy-content first).
- **Outputs:**
  - `app/src/app/goalrunner/goals/[id]/cards/page.tsx`.
  - `app/src/app/goalrunner/goals/[id]/_components/copy-card.tsx` — single card component with copy-to-clipboard.
  - Test: `app/tests/e2e/cards.spec.ts`.
- **Shared contracts:** Consumes card API endpoints.
- **Done criteria:**
  - Page lists pending cards with title + truncated body + expand-to-full action.
  - One-click copy on body works (writes to clipboard).
  - Confirm action POSTs and removes card from pending.
  - Realtime updates as new cards arrive.
- **Verification command:**
  ```bash
  cd app && npm run build && \
  curl -f -o /dev/null http://localhost:3000/goalrunner/goals/test-id/cards
  ```

### T-P1v3-F6 — Run detail page (steps, observations, outcomes)

- **Wave:** F
- **Depends on:** F1, E1 (`GET /api/goals/[id]/steps`)
- **Owner agent:** rova-implementer
- **Goal:** `/goalrunner/goals/[id]` summary view: header (status, KPI, elapsed), step timeline, observations log, current node indicator, links to plan and cards pages.
- **Inputs:** F5 API.
- **Outputs:**
  - `app/src/app/goalrunner/goals/[id]/page.tsx`.
  - `app/src/app/goalrunner/goals/[id]/_components/step-timeline.tsx`.
  - Test: `app/tests/e2e/run-detail.spec.ts`.
- **Shared contracts:** Consumes `GET /api/goals/[id]` + `/steps`.
- **Done criteria:**
  - Header shows goal_prompt, status, kpi value, last_updated.
  - Timeline shows last 50 `StepRecord`s with agent + thought (≤ 200 chars) + tool_call summary + outcome ok/err.
  - Realtime updates as steps land.
- **Verification command:**
  ```bash
  cd app && npm run build && \
  curl -f -o /dev/null http://localhost:3000/goalrunner/goals/test-id
  ```

### T-P1v3-F7 — Skill library + tool registry browser

- **Wave:** F
- **Depends on:** F1, B1 (`GET /tools`), C7 (`GET /api/skills`)
- **Owner agent:** rova-implementer
- **Goal:** `/goalrunner/library` page lists tools and skills available to the agent, with status badges and descriptions.
- **Inputs:** F5 API.
- **Outputs:**
  - `app/src/app/goalrunner/library/page.tsx`.
  - `app/src/app/goalrunner/library/_components/tool-card.tsx`, `skill-card.tsx`.
  - Test: `app/tests/e2e/library.spec.ts`.
- **Shared contracts:** Consumes `/api/tools` and `/api/skills`.
- **Done criteria:**
  - Two tabs: Tools (read-only list) + Skills (user-scope generated + shared promoted).
  - Each card shows name, description/summary, status (for skills).
  - "Request a tool" button opens a modal that publishes a `skill.requested` Inngest event (admin-gated for v1).
- **Verification command:**
  ```bash
  cd app && npm run build && \
  curl -f -o /dev/null http://localhost:3000/goalrunner/library
  ```

---

## Wave G — Final E2E + merge

**Goal:** UI-driven E2E for all 3 goals. Final security pass. Merge to main.

**Sequence:** G1 first. G2 in parallel. G3 after G1+G2. G4 final.

### T-P1v3-G1 — Run all 3 goals through UI

- **Wave:** G
- **Depends on:** all of F
- **Owner agent:** rova-implementer
- **Goal:** Drive each goal end-to-end through the UI (Playwright). Capture screenshots and videos. Confirm ≥ 2/3 reach milestone (≥ 5 cards or coherent itinerary).
- **Inputs:** Full F-wave UI + E-wave backend.
- **Outputs:**
  - `app/tests/e2e/full-goal-career.spec.ts`, `full-goal-social.spec.ts`, `full-goal-tokyo.spec.ts`.
  - `agent-workspace/02-outputs/T-P1v3-G1/screenshots/`.
  - `agent-workspace/02-outputs/T-P1v3-G1/report.md` (per-goal pass/fail + Langfuse links).
- **Shared contracts:** None.
- **Done criteria:**
  - All three Playwright specs run; ≥ 2 pass.
  - Each pass goes from `/goalrunner/<mode>/new` → form fill → goal start → ≥ 1 card visible on `/cards` page → click "Copy" works → confirm closes one card.
  - Report enumerates failures + reasons.
- **Verification command:**
  ```bash
  cd app && npx playwright test tests/e2e/full-goal-*.spec.ts
  ```

### T-P1v3-G2 — Smoke flow with `docker-compose-supabase-free.yml`

- **Wave:** G
- **Depends on:** G1
- **Owner agent:** rova-implementer
- **Goal:** Confirm the entire stack boots from a fresh laptop clone using `docker-compose-supabase-free.yml` (no hosted Supabase) and runs at least the career goal to a card.
- **Inputs:**
  - Existing `docker-compose-supabase-free.yml` (from A2).
  - Existing `scripts/run-user-flow.sh`.
  - ADR-030 (deploy per phase).
- **Outputs:**
  - Updates to `scripts/run-user-flow.sh` if needed for free-mode boot.
  - `agent-workspace/02-outputs/T-P1v3-G2/fresh-clone-log.md` — terminal log of fresh clone → boot → goal-pass.
  - `agent-workspace/06-playbooks/p1-fresh-clone.md` — operator runbook.
- **Shared contracts:** None.
- **Done criteria:**
  - On a fresh clone with only an LLM API key in `.env.local`, `./scripts/dev-up.sh && ./scripts/run-user-flow.sh --goal career` exits 0.
  - Boot time ≤ 5 minutes on a developer laptop.
  - No paid-vendor env vars required.
- **Verification command:**
  ```bash
  ./scripts/run-user-flow.sh --goal career  # against docker-compose-supabase-free.yml
  ```

### T-P1v3-G3 — Final security pass + merge approval

- **Wave:** G
- **Depends on:** G1, G2
- **Owner agent:** rova-security
- **Goal:** Final P1 security review across all wave outputs. Sign off or block.
- **Inputs:**
  - All B7 + D5 + every implementer-output's `security` notes.
  - All new tables' RLS policies.
  - All new endpoints' auth wiring.
- **Outputs:**
  - `agent-workspace/02-outputs/security-2026-04-XX-P1-final.md`.
- **Shared contracts:** N/A.
- **Done criteria:**
  - Findings categorized critical / high / med / low.
  - Critical = 0, or each critical has a written planner-accepted-risk.
  - Approved-surfaces table covers: auth on every new route, RLS on every new table, sandbox isolation for tools, secret handling, copy-payload (no PII leak), self-PR token scope.
  - Final verdict line: `MERGE APPROVED` or `MERGE BLOCKED`.

  **Note:** G4 (the actual merge to `main`) is executed by the **orchestrator** after `rova-planner` reads G3 and signs off. G4 is not a separate ticket because per `20-protocols.md §3` the orchestrator (not implementer) pushes/merges; but the planner records the decision in `agent-workspace/PROGRESS.md` and runs the merge command directly.
- **Verification command:**
  ```bash
  test -f agent-workspace/02-outputs/security-2026-04-*-P1-final.md && \
  grep -E "^MERGE (APPROVED|BLOCKED)" agent-workspace/02-outputs/security-2026-04-*-P1-final.md
  ```

---

## Cross-cutting requirements (apply to every ticket)

- **VERSIONS.md:** every implementer ticket writes one with installed package versions.
- **Done.md:** every implementer ticket writes a checkbox table mirroring the ticket's done-criteria.
- **Idempotency:** every tool dispatch carries `(run_id, tick, action_id)`; never bypass the dispatcher.
- **Observability:** every tool call → `agent_observations` row in same txn; every LLM call → `usage_events` + Langfuse span.
- **Auth:** every Next.js route uses `getAuthUser(request)`. Every FastAPI route validates the Supabase JWT or is service-role-marked.
- **OSS-first:** if an OSS package is available for a problem, copy-adapt-credit; do not reinvent.
- **No stubs:** every shipped path works end-to-end. Coming-soon screens have zero backend.
- **Branch + commit:** `feat/T-P1v3-<id>-<slug>`; commit at every green checkpoint; do not push.

---

## Per-wave deploy gate (per ADR-030)

Every wave must pass `./scripts/run-user-flow.sh` on a fresh clone before the next wave is spawned. The script exercises the most-recently-added surface:

| Wave | What `run-user-flow.sh` exercises after this wave |
|------|---------------------------------------------------|
| B | A registered tool dispatchable end-to-end |
| C | The smoke graph completes `intake → plan → exec → done` with stub agents replaced |
| D | `request_skill` event triggers a synthetic PR-or-stuck file |
| E | Career goal produces ≥ 5 copy cards |
| F | UI route smokes (curl 200) for every new page |
| G | Full Playwright + fresh-clone smoke |

If a wave's script fails, the next wave does not spawn. Planner intervenes per `20-protocols.md §2`.

---

## Open questions (non-blocking)

1. **Coder runtime — LangGraph subgraph vs Claude Agent SDK?** Default to LangGraph subgraph for consistency with the rest of the engine; D1 implementer may spike SDK for ≤ 30 min if blocked. Final choice recorded in D1's `progress.md`.
2. **Memory tables alignment.** B4 assumes A3 creates `user_memory_long` with an embedding column compatible with LiteLLM's default model dimension (1536 for OpenAI, 768 for Gemini). A3 must declare which dim and B4 reads it from a settings constant. Verify A3's schema before starting B4.
3. **GitHub token rotation.** B6/D-wave use `GITHUB_TOKEN` from env. v1 assumes a single PAT; rotation tooling deferred to P2. Acceptable for a sole-operator dev env.
4. **`docker-compose-supabase-free.yml` Storage backend.** Resume uploads in F2 use Supabase Storage. With the free-mode compose, we need either local MinIO substitute or a documented fallback (filesystem in `/work/uploads`). G2 implementer to confirm.
5. **Realtime backend in free mode.** F4 / F5 use Supabase Realtime. Free-mode compose may need a Phoenix/Realtime container. G2 implementer to confirm or document polling fallback.

These do not block ticket starts; flag if they bite during execution.

---

## Ticket count summary

| Wave | Count | IDs |
|------|-------|-----|
| B | 7 | B1, B2, B3, B4, B5, B6, B7 |
| C | 7 | C1, C2, C3, C4, C5, C6, C7 |
| D | 5 | D1, D2, D3, D4, D5 |
| E | 4 | E1, E2, E3, E4 |
| F | 7 | F1, F2, F3, F4, F5, F6, F7 |
| G | 3 | G1, G2, G3 (G4 is an orchestrator action, not a ticket) |
| **Total** | **33** | |
