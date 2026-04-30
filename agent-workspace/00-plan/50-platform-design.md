# Rova Platform — Design v1

**Status:** Draft for owner review. Successor to `agent-workspace/00-plan/10-architecture-v2.md`. Architecture-v2 stays canonical for the *what* (invariants, ADR set, P0–P6 scope). This doc is the *how*: the spine that lets multiple products share one core, the run-state visibility model, and the wave plan.

**Owner ask, restated in one sentence:** Make the agent's work *visible*, give the operator a "force-resume" button, and lay out the system as a shared core that powers `/jobright`, `/creator`, and future `/repurpose` / `/recruiter` without rewriting the agent for each.

---

## 1. Executive summary

Rova is a goal-completion agent platform. One LangGraph runtime, one durable workflow trigger (Inngest), one LLM gateway (LiteLLM), one observability surface (Langfuse + `agent_observations`) — **shared across products**. A "product" is a thin manifest: a profile schema, a rubric, a set of named *plays*, a few custom tools, and a route group on the same Next.js app.

Three things this doc nails down:

1. **Run-state machine + visibility surface** — a canonical lifecycle, the columns the UI reads, and a force-resume control that uses the resume primitive that already works (`goal_activated._resume_after_card`).
2. **Layered model** — what is stable across products vs. what every new product author must write.
3. **Wave plan** — Wave 1 is *only* visibility + manual resume on the existing F-07 reference run. Wave 2 picks up the Part-A handoff (BYOK + LangGraph nodes for the 5 stub goal kinds). Wave 3 formalizes the per-product contract and minimally completes the coder-ticket loop. Wave 4+ is Repurpose / recruiter.

What is **deferred**: multi-tenant org isolation, public skill marketplace, auto-merge by the coder agent, and a polished mode authoring UI.

---

## 2. Architecture diagram

```
┌──────────────────────────────────────────────────────────────────────────────┐
│                              CONTROL PLANE                                   │
│                          Next.js (app/, single domain)                       │
│                                                                              │
│   /jobright/*          /creator/*         /repurpose/*       /recruiter/*    │
│   (product route       (product route     (future, P-next)   (future, P-next)│
│    group)               group)                                               │
│        │                    │                  │                  │          │
│        └────────┬───────────┴──────────────────┴──────────────────┘          │
│                 │                                                            │
│        ┌────────┴────────────┐    ┌───────────────────────────┐              │
│        │ Shared UI primitives│    │ Shared API: /api/runs/*,  │              │
│        │ app/src/components/ │    │ /api/goals/*, /api/byok/* │              │
│        │   runs/   (NEW)     │    │ Auth: Supabase, RLS scoped│              │
│        │   approvals/        │    └─────────────┬─────────────┘              │
│        │   rubrics/          │                  │                            │
│        │   intake/           │                  │                            │
│        └─────────────────────┘                  │                            │
└────────────────────────────────────────────────┼─────────────────────────────┘
                              │ events (Inngest) │ Supabase (Postgres + RLS
                              │ HTTP/JSON        │   + Realtime channel-per-run)
                              ▼                  ▼
┌──────────────────────────────────────────────────────────────────────────────┐
│                               DATA PLANE                                     │
│                                                                              │
│  Inngest OSS  ────────────►  rova-agent (FastAPI)  ◄──── cron: heartbeat,    │
│  durable                     LangGraph 1.x runtime         integrity, expire │
│  workflow trigger            + AsyncPostgresSaver                            │
│                              + sub-agents (planner,                          │
│                                researcher, executor,                         │
│                                observer, critic,                             │
│                                hitl_composer,                                │
│                                learner, coder)                               │
│                                                                              │
│   ╔═════════════════════════════ EXTENSION SEAM ═══════════════════════════╗ │
│   ║ Per-product modules registered at boot:                                 ║│
│   ║   products/career   → plays/*, rubric, custom tools, intake schema      ║│
│   ║   products/creator  → ditto                                             ║│
│   ║   products/repurpose→ ditto (later)                                     ║│
│   ║ Core graph topology, state schema, run-state machine — UNCHANGED.       ║│
│   ╚═════════════════════════════════════════════════════════════════════════╝│
│                              │                                               │
└──────────────────────────────┼───────────────────────────────────────────────┘
                               │
        ┌──────────────────────┼─────────────────────────────────────┐
        │                      │                                     │
        ▼                      ▼                                     ▼
┌──────────────┐   ┌────────────────────┐                 ┌─────────────────────┐
│ LiteLLM      │   │ Playwright worker  │                 │ Langfuse self-host  │
│ self-host    │   │ + browser-use      │                 │ (traces, costs)     │
│ rova-plan/   │   │ via Envoy egress   │                 │                     │
│ exec/classify│   │ allow-list         │                 │ + agent_observations│
│ x-rova-role  │   │ (DockerSandbox)    │                 │   in Postgres       │
└──────────────┘   └────────────────────┘                 └─────────────────────┘
```

The double-ruled box is the **extension seam**: the only place a new product touches code. Everything above it is stable infrastructure. Everything below it is a single self-host stack.

---

## 3. Layered model (the spine)

| Layer | What it is | Stable? | Files / paths |
|---|---|---|---|
| **L0 — Infra** | Postgres, Redis, Inngest OSS, Envoy egress proxy, DockerSandbox | Stable. New products do not touch this. | `docker-compose.yml`, `scripts/dev-up.sh` |
| **L1 — Core agent runtime** | LangGraph graph topology, `GoalState` TypedDict, tool registry, LiteLLM gateway, Langfuse callback | Stable. New products do not change graph topology or `GoalState`. | `rova-agent/src/rova_agent/agents/{graph,state,base}.py`, `tools/__init__.py`, `llm.py` |
| **L2 — Platform services** | HITL composer, approval queue, skill request loop, run-state machine, usage cap, integrity cron, copy-payload card surface | Stable; extended by L3 via plugin manifests, never via forks | `agents/hitl_composer.py`, `tools/hitl/*`, `routes/cards.py`, `workflows/integrity_cron.py`, `inngest_handlers/*` |
| **L3 — Product modules** | Per-product manifest: profile schema + rubric + plays + custom tools + (future) plays-to-subgraph dispatcher | **Per product** | `products/<name>/...` (NEW directory; today partially scattered in `routes/goals.py:_demo_plan`, `app/src/lib/scoring`, `creator_v1` rubric) |
| **L4 — Frontends** | Next.js routes, shared components, BYOK, billing | Per product (route group) on top of shared component lib | `app/src/app/<product>/`, `app/src/components/{runs,approvals,rubrics,intake}/` |

### Extension contract — what an architect MUST author when adding product N+1

1. **`products/<name>/profile.schema.json`** — JSON Schema for intake. Required + accelerator + informational fields. Generates the intake form and the planner's `prereq_spec.required` validator.
2. **`products/<name>/plays/*.md`** — named plays. One file per top-level user intent ("score-my-resume", "draft-applications", "cut-clips-from-webinar"). Each play declares: input schema, output schema, the LangGraph subgraph it targets, the approval gates, the rubric to score outputs against. Career-ops `modes/` is the model.
3. **`products/<name>/rubric.yaml`** — scoring rubric. Generalize the existing `RUBRICS.creator_v1` (10-dim) into a typed YAML. Score is computed in the observer / hitl_composer node and surfaced on every output card.
4. **`products/<name>/tools/*.py`** — custom `BaseTool` subclasses, auto-registered into `rova_agent.tools.TOOLS` at boot via a manifest loader. Examples that exist today: `portals_scan`, `brand_voice_match`, `post_compose`, `swipe_match`.
5. **`products/<name>/ui/`** — Next.js route group (`app/src/app/<name>/`). Reuses the shared `components/runs/`, `components/approvals/`, `components/rubrics/` components. The product owns only its product-specific surfaces (e.g. job board, content composer).

### Extension contract — what an architect MUST NOT change

- Top-level LangGraph topology (`agents/graph.py`'s `NODE_NAMES` and routing). New work is a sub-graph dispatched from inside `executor` via the `_PerNodeDispatcher` pattern, or a new tool registered in L1.
- `GoalState` shape. If a product needs extra state, it goes in `prereq_spec` or in product-owned tables joined by `run_id` — never as new top-level keys.
- The run-state machine (Section 4) and the columns the UI reads.
- The skill-request locked event contract (`rova/skill.request`, see `tools/hitl/request_skill.py:8`).
- The Inngest event names already in production (`rova/goal.activated`, `rova/run.card_confirmed`, `rova/skill.request`, `rova/run.outcome_recorded`).

---

## 4. Run-state machine + visibility design

This is the user's #1 ask. Three sub-sections: (a) what's actually happening today, (b) the canonical state machine we converge on, (c) the visibility surface and the manual resume flow.

### 4.1 What is actually happening today (verified by reading the code)

**The "tick" the user is anxious about is not a wall-clock scheduler. The user's premise is wrong. Evidence:**

- `inngest_handlers` and `workflows/goal_activated.py:71` call `graph.ainvoke(state, config)` *once per Inngest event*. The graph runs to the next `interrupt()` and exits. (`goal_activated.py:99-111`.)
- `agents/graph.py:111-141` — every `_route_after_*` function returns `END` whenever `wait_reason` is set. The graph terminates on interrupt; it does not poll.
- `state.tick` and `state.tick_budget` (`agents/state.py:75`) are an in-memory counter and budget for executor invocations *inside a single `ainvoke`*. They cap a runaway loop within one event handler. They are not "ticks every N seconds."
- The only cron in the codebase is `workflows/integrity_cron.py` — hourly cleanup of `application_tracker` and `scheduled_posts`. That has nothing to do with the agent loop.
- `workflows/state.py:248` defines a `GoalTickData` event payload, but no scheduler is firing `rova/goal.tick`. It's a stub for a future weekly cron.

So the actual problem is **visibility, not cost**. The agent is correctly idle when waiting for an interrupt — the UI just doesn't tell you that. The user perceives "is it doing anything?" because the run-detail page has no live state badge, no "blocked because" banner, and no force-resume control.

**There is also a real, separate problem: three diverged run-state models.**

- `agents/state.py` `GoalStatus`: `intake | planning | running | awaiting_user | blocked | done | failed`
- `workflows/state.py` `RunStatus`: `running | waiting_approval | paused | complete | error`
- Migration 005 enum `agent_run_status`: `running | waiting_approval | paused | complete | error | cancelled`

Routes (`routes/goals.py:266-283`) write the literal `'running'` and stash `goal_kind` inside the `state` jsonb. The TypedDict status field never reaches the DB enum. **Wave 1 must converge these.**

### 4.2 Canonical state machine

One enum, used by the TypedDict, the DB column, and the UI. Migration drops the old `agent_run_status` and recreates with this set:

```
queued        — row inserted, Inngest event fired, handler not yet picked up
planning      — planner active or planner→executor transition
running       — executor / sub-agent active, no interrupt pending
awaiting_tool — tool call in flight (browser, LLM, sandbox); has timeout
awaiting_human— wait_reason ∈ {intake, prereq_fix, approval, replan_confirm}
blocked       — observer flagged discard_branch and critic could not append
paused        — operator clicked Pause; no work until resume event
done          — terminal, KPI satisfied
failed        — terminal, last_error populated
cancelled     — terminal, operator cancelled
```

**Transitions:**

| From | To | Trigger |
|---|---|---|
| `queued` | `planning` | `rova/goal.activated` handler picks up event |
| `planning` | `awaiting_human` | planner emits `wait_reason='prereq_fix'` |
| `planning` | `running` | planner returns plan, no missing required values |
| `running` | `awaiting_tool` | executor enters tool node; heartbeat updates `last_heartbeat_at` |
| `awaiting_tool` | `running` | tool returns, observer classifies done/partial/failed |
| `running` | `awaiting_human` | hitl_composer emits a card, sets `wait_reason='approval'` |
| `awaiting_human` | `running` | `rova/run.card_confirmed` (or new `rova/run.intake_answered`) handler resumes graph via `Command(resume=...)` |
| `running` | `blocked` | observer's `discard_branch=True` and critic's appended plan re-fails twice |
| any non-terminal | `paused` | operator clicks Pause → `rova/run.pause.requested` fires |
| `paused` | `running` | operator clicks Resume → `rova/run.resume.requested` fires |
| any non-terminal | `cancelled` | operator clicks Cancel → `rova/run.cancel.requested` |
| `running` | `done` | observer sees all plan nodes done, learner runs, graph hits `END` |
| any | `failed` | unhandled exception in handler; `last_error` populated |

### 4.3 New columns on `agent_runs` (migration shape, not SQL)

Add the columns the UI needs to render the live state badge and "blocked because" banner without reading the jsonb blob. All scoped to `agent_runs`:

| Column | Type | Purpose | Index |
|---|---|---|---|
| `last_heartbeat_at` | `timestamptz` | Updated by heartbeat cron and on every node entry/exit. UI computes "last activity Xs ago." | btree |
| `current_node` | `text` | LangGraph node name (`planner`, `executor`, etc.). Already partially present as `current_node_id`. Reuse. | — |
| `current_step` | `text` | Plan node id from `state.plan[*].id`. | — |
| `current_thought` | `text` | One-sentence thought, ≤200 chars. Already exists per `routes/goal.py:60`. | — |
| `next_action_eta` | `timestamptz` nullable | If known — e.g. when `step.sleep_until` is in flight. | btree, partial `WHERE next_action_eta IS NOT NULL` |
| `wait_reason` | enum | Already exists in routes; promote to a typed enum: `none | intake | prereq_fix | approval | replan_confirm`. | — |
| `wait_ref` | `text` | Approval id, prereq missing-values csv, etc. Already exists. | — |
| `blocked_reason` | `text` nullable | Set when status transitions to `blocked` or `failed`. Surfaced verbatim in UI banner. | — |
| `tick_count` | `integer` | Mirror of `state.tick`. Keeps it queryable without parsing jsonb. Existing column is fine; rename row alias if needed. | — |
| `last_error` | `text` | On `failed`. | — |
| `paused_at` | `timestamptz` nullable | Operator-initiated pause. | — |
| `resumed_at` | `timestamptz` nullable | Last resume event. | — |

Index on `(status, last_heartbeat_at DESC)` so the operator dashboard can list "stale runs" cheaply.

### 4.4 Replace the imagined polling tick with explicit primitives

There is no polling tick to remove. There is a cheap heartbeat to *add*:

1. **Heartbeat cron** (Inngest cron, every 30s) — for runs where `status NOT IN ('done','failed','cancelled','paused','queued')`, fetch the LangGraph state via `graph.aget_state(config={"configurable":{"thread_id":run_id}})` and update `current_node`, `current_thought`, `last_heartbeat_at`, `next_action_eta`. This is the only "tick" we need. It's read-only on the LangGraph side. Cite [Inngest waitForEvent](https://www.inngest.com/docs/features/inngest-functions/steps-workflows/wait-for-event) for the durability model.
2. **Event-driven advance** — already what's happening. Keep it.
3. **No background "drive the graph" loop.** If a run is in `awaiting_human` and no event arrives, it stays there. That is correct behaviour; the UI will tell the operator.

Cite [LangGraph Persistence + interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts) — `aget_state` returns a `StateSnapshot` with `next` (pending node names), `values` (current state dict), `tasks` (interrupted tasks with `.interrupts`). That is exactly what the heartbeat needs.

### 4.5 Manual wake / force-resume flow

End-to-end:

```
User clicks "Force resume" in UI
  │
  ▼
POST /api/runs/:id/resume    (Next.js route, RLS-checked)
  │  validates run.status ∈ {paused, blocked, awaiting_human}
  │  writes audit row to operator_alerts (kind='manual_resume')
  ▼
inngest.send("rova/run.resume.requested", {run_id, user_id, reason})
  │
  ▼
rova-agent Inngest handler `run-resume-requested`
  │  load AsyncPostgresSaver checkpointer
  │  graph = build_real_graph(checkpointer=ck)
  │  config = {"configurable": {"thread_id": run_id}}
  │  state_snap = await graph.aget_state(config)
  │  if state_snap.next is empty and run is paused:
  │     graph.ainvoke(None, config)    # bare resume from last checkpoint
  │  elif run is awaiting_human:
  │     graph.ainvoke(Command(resume={"action":"force_resume"}), config)
  │  else:
  │     no-op, write alert "resume on illegal state"
  ▼
Graph runs to next interrupt or END
heartbeat cron picks up new state within 30s
UI Realtime channel-per-run pushes status update
```

The `_resume_after_card` function in `goal_activated.py:114` is the working template. The new handler is the same shape with a different event name and a permissive `Command` payload. **No new abstraction needed.**

### 4.6 Run-detail page (shared component, every product reuses)

Lives at `app/src/components/runs/RunDetail.tsx`. Wired into `/jobright/runs/[id]`, `/creator/runs/[id]`, future `/repurpose/runs/[id]`. The only product-specific bit is the right-rail (which custom tabs to show). The core panel is identical.

Visible elements, top to bottom:

- **Header**: goal prompt, product badge, status badge (color-coded by state), age.
- **Live state strip**: `current_node` · `current_thought` · "last activity 12s ago" (computed from `last_heartbeat_at`).
- **Blocked-because banner** (only when `blocked_reason IS NOT NULL`): full text + a "Force resume" button + "Cancel run" button.
- **Awaiting-human banner** (only when `wait_reason ∈ ('approval','prereq_fix','intake')`): "Waiting on you" + deep link to the approval card / intake form.
- **Plan timeline**: DAG of `plan[]` with status per node.
- **Step log**: scrollable, append-only. One row per `agent_observations` row. Newest first. Filter by node / agent / kind. Click a row to expand into the full thought / action / outcome json.
- **Controls** (footer): Pause (enabled when running), Force resume (enabled when paused/blocked/awaiting_human), Cancel (always enabled), Re-plan (enabled when blocked).
- **Cost & token meter**: read from `total_cost_usd`, `total_tokens` — already on `agent_runs`.

All of these read from the columns above + `agent_observations` + `approval_queue`. No new data sources.

### 4.7 Worker + sandbox topology

#### 4.7.1 Today's reality — verified against code

| Component | What ADR-022 says | What actually runs today | Divergence | Evidence |
|---|---|---|---|---|
| **Tool execution** | "DockerSandbox core" wraps tool calls | All tools execute in-process via `executor.py:_invoke_tool → tool.ainvoke(args)` — no process boundary | No DockerSandbox class exists anywhere in the repo | `agents/executor.py:120-124` |
| **`sandbox_required` field** | Implies a routing gate that checks the flag | Declared on `BaseTool` subclasses (e.g. `portals_scan.py:172`, `brand_voice_match.py:121`) but no caller reads it | Dead field; flag has no runtime effect | All registry tools |
| **Playwright / browser tools** | Separate "DockerSandbox" container | `playwright-worker` in compose runs `["sleep","infinity"]` — a stub with no listener. Browser launched in-process via `browser_singleton.py:62-68` (local Chromium). Remote connect possible via `PLAYWRIGHT_REMOTE_URL` env var but not configured by default. | Sidecar exists as a compose service but is not actually serving; browser lives inside rova-agent | `docker-compose.yml:358-360`, `tools/web/browser_singleton.py:57-68` |
| **Coder agent / subprocess** | Implied sandbox for generated code | `coder.py:283-297` runs `subprocess.run(["git","-C", str(REPO_ROOT),...])` against the live repo working tree; `_run_pytest_default` runs `uv run pytest` as a subprocess in `REPO_ROOT/rova-agent/` | Live repo mutation by the LLM-driven coder agent — the one truly dangerous in-process surface | `agents/coder.py:283-297, 300-311` |
| **Egress** | Envoy deny-all + allow-list | Envoy runs as `envoy-egress` container on port 10000; rova-agent is on the same `rova-net` network | Envoy is real and running, but rova-agent itself does not enforce routing all outbound through Envoy — it depends on network-level routing not enforced in local compose | `docker-compose.yml:332-349` |

**Summary of divergence:** ADR-022's "DockerSandbox core" claim has no implementation. The only enforced boundary today is Envoy egress (network-level). Tool args are pydantic-validated; they are not free-form code execution. The coder agent is the one current foot-gun.

#### 4.7.2 Threat model — what is and is not dangerous

**Dangerous agent outputs (require containment):**
- LLM-generated Python source written by the coder agent to `TOOL_DIR` and executed via `pytest` subprocess — arbitrary code runs inside the rova-agent container against the live repo working tree (`coder.py:190-200, 283-297`).
- Browser execution against third-party web pages: if a target page injects a script that exfiltrates context through browser storage, the in-process Playwright instance shares the rova-agent process. Blast radius is limited by Envoy egress but not fully contained.
- Any future tool that accepts a `code: str` argument and `exec()`s it — none exist today, but the pattern must be blocked at the tool registry level.

**Not dangerous (no containment required for Wave 1):**
- Pure LLM text generation (planner, observer, critic, hitl_composer, learner) — LiteLLM is the only egress, gated by Envoy allow-list.
- DB writes via asyncpg ORM calls — scoped by Supabase RLS; no shell involved.
- ATS tool calls (greenhouse, lever, workday) — pydantic-validated args, outbound HTTP only, gated by Envoy.
- Brand voice / rubric scoring tools — pure Python math + one LiteLLM classify call.
- HITL / card / skill tools — Postgres writes only.

**The practical blast-radius question for Wave 1:** a compromised or misbehaving tool call that gets through argument validation can at worst: (a) exfiltrate data via an Envoy-allowed host, or (b) write garbage to Postgres. It cannot run arbitrary shell commands because no tool today passes LLM-controlled strings to `subprocess` or `exec()` — except the coder agent.

#### 4.7.3 Decision for Wave 1 — sandbox posture

**Recommendation: Option A — keep all standard tools in-process; defer Modal/E2B; move coder workspace dir to `/tmp` (already planned as Wave 3 §5.3).**

Rationale:

1. **The threat surface is already narrow.** Tools receive LLM-generated *arguments* validated by pydantic `args_schema`, not LLM-generated *code*. The executor validates arg types before calling `ainvoke`. This is fundamentally different from a code-execution sandbox use case.
2. **The coder agent is the one real exception — and it is already deferred.** §5.3 already commits to moving coder writes to `/tmp/coder/<request_id>/` in Wave 3 and gating PR creation behind an explicit operator action. No new decision needed here; just confirm that coder is not reachable from the standard goal flow until Wave 3 hardens it.
3. **Playwright sidecar is ready but not wired.** The `playwright-worker` container exists. All that is needed to fully isolate browser execution is to set `PLAYWRIGHT_REMOTE_URL=ws://playwright-worker:9323` and have the sidecar actually start the browser server (e.g. `chromium --remote-debugging-port=9323 --headless`). This is a single compose + env-var change, not an architectural change. Mark it as a Wave 1 hardening ticket (W1-T8, small).
4. **Modal/E2B add paid vendor dependency and cold-start latency for no Wave 1 benefit.** ADR-024 and the core-path invariant require no paid vendor on the required path. Modal is a paid vendor. E2B's free tier is a single $100 credit — it is not a sustainable OSS-required-path option. Neither option addresses the actual threat (coder subprocess) better than the `/tmp` workspace move already planned. Defer both to per-product `sandbox_class` opt-in (§4.7.5).
5. **Envoy egress is the structural backstop.** Even if a tool misbehaves, outbound exfiltration is gated by the deny-all allow-list. This provides defense-in-depth at zero added complexity.

**Wave 1 sandbox to-do list (concrete):**
- W1-T8 (small): configure `playwright-worker` to actually serve a CDP endpoint and set `PLAYWRIGHT_REMOTE_URL` in rova-agent's compose env. Browser moves from in-process to sidecar. No code changes to tool logic needed.
- Nothing else for Wave 1. Coder sandboxing is Wave 3.

#### 4.7.4 Worker pattern decision — keep `graph.ainvoke` inside `step.run`

**Today's execution model:** `goal_activated.py:40-45` calls `step.run("drive-real-graph", lambda: _drive_real_graph(...))`. Inside `_drive_real_graph` (`goal_activated.py:99-111`), the full `graph.ainvoke` runs synchronously within the Inngest step. This means: one Inngest function invocation = one full LangGraph run to its next interrupt.

**Decision: Keep this for Wave 1 and Wave 2. Do not split rova-agent into API + separate worker process.**

Rationale:

1. **Inngest is already the worker.** Inngest OSS handles queue, retry (configured at `retries=2`), durability, and event-driven fan-out. The rova-agent FastAPI process is effectively a "worker" that Inngest activates via webhook. There is no idle polling loop and no thread pool to manage — Inngest fires a webhook when there is work.
2. **Concurrency is configurable at the function level with no architectural change.** When load increases, add `concurrency=[{"key": "event.data.user_id", "limit": 1}]` to `@client.create_function(...)`. This creates a virtual per-user queue enforced by Inngest, not by the application. No separate worker process, no Redis queue management, no additional service to deploy. Inngest steps waiting on `sleep` or `waitForEvent` do not consume concurrency slots, so the queue drains itself naturally.
3. **Splitting adds an HTTP boundary with no Wave 1 payoff.** A separate worker process means a new service, a new queue discipline, a new failure mode (worker dead while API alive), and a new deployment target. The user's scale is explicitly not large today. The cost/complexity ratio is unfavorable.
4. **The `step.run` wrapper already gives durability.** If the rova-agent container crashes mid-`ainvoke`, Inngest retries the step from the beginning (not from mid-graph — LangGraph checkpointing handles that). This is the durability model already in place.

**When to revisit:** if p95 of `graph.ainvoke` exceeds Inngest's step timeout (default 2 hours in OSS), or if concurrent runs on one worker cause memory pressure, split the worker. At that point the split is: rova-agent HTTP stays as the Inngest webhook receiver; a second `rova-worker` container runs `uvicorn` on the same codebase with `INNGEST_WORKER_MODE=1` and no HTTP routes exposed. The Inngest client points at both. This is a single compose change, not a rewrite.

#### 4.7.5 Per-product extension hook — `sandbox_class` in play front-matter

This is a design-level reservation for Wave 3+, not a Wave 1 deliverable.

When play manifests are formalized (§6, Wave 3), each play's front-matter may declare:

```yaml
sandbox_class: null              # default — in-process tool execution
sandbox_class: playwright_sidecar  # browser tools routed to PLAYWRIGHT_REMOTE_URL
sandbox_class: ephemeral_modal     # per-task Modal sandbox (Wave 4+, BYOK Modal token)
sandbox_class: ephemeral_e2b       # per-task E2B sandbox (Wave 4+, BYOK E2B token)
```

The executor's `_invoke_tool` checks `tool.sandbox_required` (already declared on every `BaseTool`) and, when a play sets a non-null `sandbox_class`, wraps the tool invocation in the appropriate sandbox adapter. No adapter needs to exist until a product ships that requires it.

This keeps the core topology stable. `repurpose` video transcription tasks, for example, could opt into `ephemeral_modal` for GPU-backed tasks without changing L0–L2. The `sandbox_class` is a per-product concern, not a platform concern.

Constraint: `ephemeral_modal` and `ephemeral_e2b` require a user-supplied API key (BYOK pattern, same as W2-T1 BYOK for LLMs). They must never appear on the required-path default.

#### 4.7.6 Migration impact — no new tables for Wave 1

§4.7's decisions add **no new tables** to the Wave 1 migration set.

- Sandbox execution events (tool start, tool end, sandbox boot, sandbox exit) are `agent_observations` rows with `kind='sandbox.tool_start'` / `kind='sandbox.tool_end'`. The `agent_observations` schema already accepts arbitrary `kind` values and a `payload` jsonb column.
- Playwright sidecar wire-up (W1-T8) is an env-var + compose change only — no schema touch.
- The `sandbox_required` field on `BaseTool` is already in-code; no DB column needed to represent it.

---

## 5. Self-improvement / coder-ticket loop — honest report

### 5.1 What exists today

The pieces are all there but the loop does not close end-to-end.

| Piece | File | State |
|---|---|---|
| `request_skill` tool — agent flags a missing capability, inserts `skill_requests` row, fires locked `rova/skill.request` event | `tools/hitl/request_skill.py` | **Working.** Locked contract. |
| Inngest handler — picks up `rova/skill.request`, drives Coder | `inngest_handlers/skill_requested.py` | **Working.** |
| Coder agent — drafts tool source + pytest, writes both files, runs the test, retries up to 3 times, optionally opens a PR | `agents/coder.py` | **Working in part.** See safety issue below. |
| Learner agent — at end of run, classifies the trajectory and writes a row to `skill_library` with `status='generated', scope='user'` | `agents/learner.py` | **Working.** |
| `record_outcome` — writes thought/action/outcome to `agent_observations` after every tool call | `tools/hitl/record_outcome.py` | **Working.** |
| Promotion — generated → reviewed → promoted → deprecated | `skill_library` schema | **Schema exists, no UI, no policy code.** |

### 5.2 Where it stops

1. **Learner does not file feature-request tickets.** It only writes skills with `status='generated'`. There is no "missing capability detected ≥N times → open a ticket" loop. The agent today knows how to *retry* but not how to *escalate*.
2. **Coder commits to the live repo via subprocess.** `coder.py:283-297` runs `git checkout -b auto/skill-<id>` + `git add` + `git commit` against `REPO_ROOT`. It only skips push if `GITHUB_TOKEN` is absent; PR creation is a TODO comment (`pr_create_not_wired_in_env`). This is **not safe to leave as-is** in any operator-visible workflow. Live repo mutation by an LLM, even on a branch, is a foot-gun.
3. **No promotion gate.** `skill_library` rows sit at `generated` forever. No reviewer UI, no concordance check, no auto-promote rule code despite ADR-027 specifying one.

### 5.3 Three concrete bullets to close the loop (Wave 3, not Wave 1)

- **Add `feature_requests` table + `request_feature` HITL tool.** Learner detects "this kind of capability gap was hit ≥ N times across distinct runs," calls `request_feature`, which inserts a row and emits `rova/feature.requested`. Operators see these in a queue at `/admin/feature-requests`. Coder is *not* triggered automatically.
- **Sandbox the coder agent.** Coder writes to a workspace dir (`/tmp/coder/<request_id>/`), runs the test there, and emits a JSON artifact. A separate, gated, human-triggered job picks up the artifact, opens a draft PR via the GitHub API. **Coder never touches the live repo working tree. PR is always draft. PR is never auto-merged.** This is a non-negotiable safety stance.
- **Promotion gate code.** Implement ADR-027's `auto_promote` rule: if a generated skill is invoked successfully `≥3` times by `≥2` distinct users, auto-flip to `promoted` for the user's own scope. Cross-user shared promotion stays manual (moderator UI in P-later).

Do not implement Wave 3 in Wave 1. The user explicitly said: *"have a plan how it'll work, don't implement now."*

---

## 6. Per-product extension contract — career-ops-inspired

A "product" today is unevenly defined. `routes/goals.py:_demo_plan` already branches on `goal_kind` and returns hard-coded plan stubs for `creator_setup`, `creator_compose`, `portal_scan`, etc. The rubric (`RUBRICS.creator_v1`) is hard-coded in the app. Custom tools (`brand_voice_match`, `post_compose`, `portals_scan`) are scattered under `rova-agent/.../tools/registry/`. There is no manifest. Wave 3 formalizes this. The shape we're committing to:

```
products/
  career/
    profile.schema.json
    plays/
      score-resume.md
      apply-to-jobs.md
      portal-scan.md
    rubric.yaml
    tools/
      portals_scan.py        (move from .../tools/registry/)
      resume_score.py
    ui/                      (mounted at app/src/app/jobright/)
  creator/
    profile.schema.json
    plays/
      compose-post.md
      adapt-from-swipe.md
      schedule-post.md
    rubric.yaml              (move RUBRICS.creator_v1 here)
    tools/
      brand_voice_match.py
      post_compose.py
      swipe_match.py
    ui/                      (mounted at app/src/app/creator/)
  repurpose/                 (Wave 4)
    profile.schema.json
    plays/
      cut-clips-from-webinar.md
      generate-li-carousel.md
    rubric.yaml
    tools/
      transcribe.py
      engagement_clip_extractor.py
    ui/
```

### 6.1 What each file does

- **`profile.schema.json`** — JSON Schema with three named groups: `required`, `accelerator`, `informational`. The intake form is generated from this. The planner validates `prereq_spec.required ⊆ schema.required`. Replaces the today-hard-coded `_prereq_for(kind)` in `routes/goals.py:120`.
- **`plays/<name>.md`** — front-matter + body. Front-matter declares `inputs`, `outputs`, `subgraph` (defaults to the standard graph), `approval_gates`, `rubric`. Body is the system prompt fed to the planner when the user invokes this play. Career-ops `modes/oferta.md`, `modes/pdf.md`, `modes/scan.md` are the model.
- **`rubric.yaml`** — typed dimensions, weights, and a target threshold. Output of every play is scored against this and the score appears on the approval card.
- **`tools/*.py`** — `BaseTool` subclasses. A boot-time loader walks `products/*/tools/*.py` and adds them to `rova_agent.tools.TOOLS`.
- **`ui/`** — Next.js route group. Today already at `app/src/app/jobright/` and `app/src/app/creator/`. The product owns its bespoke views (jobs board, composer); shared `RunDetail`, `ApprovalCard`, `IntakeForm`, `RubricMeter` come from `app/src/components/`.

### 6.2 Worked example — career today, mapped to the contract

| Contract slot | Today's location |
|---|---|
| `profile.schema.json` | hard-coded in `routes/goals.py:120 _prereq_for("career")` and `agents/planner.py:88 _validate_prereq_spec` (career branch) |
| `plays/score-resume.md` | not a play yet; "Run match" button hooks into a sync `/api/jobs/score` |
| `plays/apply-to-jobs.md` | partially in `_demo_plan("career")` and the F-07 ref design in arch-v2 §5 |
| `plays/portal-scan.md` | `_demo_plan("portal_scan")` |
| `rubric.yaml` | not yet defined for career |
| `tools/portals_scan.py` | already exists in tools registry |
| `ui/` | `app/src/app/jobright/*` |

The Wave 3 ticket consolidates these.

### 6.3 Worked example — repurpose, future

| Contract slot | What gets authored |
|---|---|
| `profile.schema.json` | `required: [source_url]`, `accelerator: [linkedin_oauth, x_oauth, brand_kit_uploaded]`, `informational: [target_platforms[], voice_sample]` |
| `plays/cut-clips-from-webinar.md` | "transcribe → chunk by topic → score each chunk for engagement → return top 5–8 with timestamps" subgraph |
| `plays/generate-li-carousel.md` | "given clip + voice profile → produce 8-slide carousel JSON, score against rubric, emit approval card" |
| `rubric.yaml` | reuse `creator_v1` 10-dim with weight overrides for B2B context |
| `tools/transcribe.py` | new — uses LiteLLM whisper |
| `tools/engagement_clip_extractor.py` | new — LLM-powered scorer |
| `ui/` | `/repurpose/new`, `/repurpose/runs/[id]`, `/repurpose/library` |

Repurpose adds two custom tools, one rubric (or override), three plays, one schema, and one route group. **It does not change L0–L2.**

---

## 7. Wave plan

Each wave is independently shippable. Wave 1 is the user's actual ask and is the only wave that should start now.

### Wave 1 — Visibility + manual resume on existing F-07 reference run

**Goal:** the operator opens a real career run, sees what state it's in, sees what node it's at, sees why it's blocked if it's blocked, and can click Force Resume / Pause / Cancel. No fake data anywhere on this page. Verified against a real run, not a fixture.

Tickets, in execution order:

1. **W1-T1: Converge run-state enum.** Drop and recreate `agent_run_status` to the canonical 11-value set (Section 4.2). Update `agents/state.py:GoalStatus`, `workflows/state.py:RunStatus`, all writers. Done-criteria: `pytest -q` green; `routes/goals.py:start_goal` writes one of the canonical values and the same value reads back. Touched files: `supabase/migrations/<new>_run_status_canonical.sql`, `rova-agent/src/rova_agent/agents/state.py`, `rova-agent/src/rova_agent/workflows/state.py`, `rova-agent/src/rova_agent/routes/goals.py`, `rova-agent/src/rova_agent/routes/goal.py`.
2. **W1-T2: Add visibility columns.** Migration adds `last_heartbeat_at`, `next_action_eta`, `blocked_reason`, `paused_at`, `resumed_at` (Section 4.3). Done-criteria: migration applies clean, `agent_runs` selectable with new columns. Touched: `supabase/migrations/<new>_agent_runs_visibility.sql`.
3. **W1-T3: Heartbeat cron.** New Inngest cron (every 30s in dev, every 60s in prod). For each non-terminal run, calls `graph.aget_state` and updates the visibility columns. Done-criteria: a paused run's `last_heartbeat_at` advances; a terminated run's does not. Touched: `rova-agent/src/rova_agent/workflows/heartbeat_cron.py` (NEW), `rova-agent/src/rova_agent/workflows/__init__.py`.
4. **W1-T4: Resume / pause / cancel handlers.** New events `rova/run.resume.requested`, `rova/run.pause.requested`, `rova/run.cancel.requested`. Handlers mirror `_resume_after_card` (`workflows/goal_activated.py:114`). Pause writes `paused_at` and a sentinel that the heartbeat respects. Done-criteria: e2e test fires resume on a paused run, run advances. Touched: `rova-agent/src/rova_agent/workflows/run_control.py` (NEW), `rova-agent/src/rova_agent/events.py`.
5. **W1-T5: API routes.** `POST /api/runs/:id/resume|pause|cancel` in Next.js. RLS-checked. Each emits one Inngest event and writes one `operator_alerts` row. Done-criteria: hitting the endpoint with auth returns 202; the event arrives at the worker. Touched: `app/src/app/api/runs/[id]/{resume,pause,cancel}/route.ts` (NEW).
6. **W1-T6: `RunDetail` shared component + product mounts.** Build `app/src/components/runs/RunDetail.tsx` with the Section 4.6 spec. Mount at `/jobright/runs/[id]/page.tsx` (and `/creator/runs/[id]/page.tsx`, even if the latter is just to prove reuse). Realtime subscription to `agent_runs` and `agent_observations` channel-per-run. Done-criteria: a real career run shows live state, blocked banner appears for an actually-blocked run, Force Resume on a paused run triggers W1-T4 and the page updates within 1s. Touched: `app/src/components/runs/RunDetail.tsx` (NEW), `app/src/app/jobright/runs/[id]/page.tsx`, `app/src/app/creator/runs/[id]/page.tsx`.
7. **W1-T7: Validator.** End-to-end: start a real career run with a real resume, pause it, see the state, force-resume, confirm it advances, see a blocked failure mode (induce by killing LiteLLM mid-run), see the blocked banner, see the cancel button work. Done-criteria: written as a one-page validator report at `agent-workspace/02-outputs/W1-validator.md`.

**Wave 1 size:** medium. ~7 tickets, half infra + half UI. No new agents, no new ML.

### Wave 2 — BYOK + LangGraph nodes for career's stub goal kinds (the existing handoff)

This is exactly Part A of `agent-workspace/00-plan/19-handoff.md`. Pulled forward verbatim:

- **W2-T1: BYOK** — migration `040_user_llm_keys`, encrypt with `pgp_sym_encrypt`, settings UI, LiteLLM per-user-key middleware in both `app/src/lib/litellm.ts` and `rova-agent/.../llm.py`. Daily USD cap from `user_llm_keys.daily_usd_cap`.
- **W2-T2: Real LangGraph nodes** for `creator_setup`, `creator_compose`, `creator_adapt_post`, `creator_schedule_post`, `portal_scan`. Replace the `_demo_plan` stubs with planner output that drives real `_PerNodeDispatcher` calls into the existing tools.
- **W2-T3: Match scoring as background workflow** — `rova/career.match_scoring` event, chunks of 50.
- **W2-T4: Adzuna salary connection guide** on settings page.

Touched files: `app/src/lib/litellm.ts`, `app/src/app/jobright/onboarding/`, `app/src/app/jobright/settings/`, `rova-agent/src/rova_agent/llm.py`, `rova-agent/src/rova_agent/agents/planner.py`, `rova-agent/src/rova_agent/routes/goals.py`, plus per-goal-kind node modules. Defer Repurpose explicitly.

### Wave 3 — Per-product contract + minimal coder-ticket completion

- **W3-T1: `products/<name>/` directory layout** for `career` and `creator`. Move `RUBRICS.creator_v1` into `products/creator/rubric.yaml`. Move custom tools. Boot-time loader populates `tools.TOOLS`.
- **W3-T2: Plays manifest** with one play per existing goal kind. Planner reads play front-matter when a play name is provided.
- **W3-T3: `feature_requests` table + `request_feature` tool**. Wired into Learner with the "≥N detections" rule.
- **W3-T4: Coder sandboxing.** Move all writes to `/tmp/coder/<request_id>/`. PR creation behind explicit `--enable-coder-pr` env flag. PR always draft. Operator triggers PR creation manually.
- **W3-T5: Auto-promote rule code** for user-scope skills. Shared-scope promotion stays manual.

### Wave 4 — Product Launcher

Wave 4 is the **Product Launcher** — a paid product that takes a customer's project (new or existing) and drives the agent through a structured workflow to get their first 10 customers, or, for a live product, meaningfully more. The full play set, intake schema, rubric, and pricing model will be owner-specced when Wave 3 ships. For now, Wave 4 is reserved as the flagship paid product wedge. Repurpose and other vertical wedges move to Wave 5+.

> **Owner spec pending.** Do not design or implement Wave 4 until the owner provides the spec after Wave 3 ships.

### Wave 5+ — Repurpose, vertical wedges

Per Part B of the handoff. Executes only after Wave 4's Product Launcher ships.

---

## 8. Risks + non-goals

### Non-goals (explicit)

- No multi-tenant org isolation in Wave 1. Single-user RLS only.
- No auto-merge by coder agent, ever.
- No coder write to live repo working tree.
- No paid LLM vendor on the required path.
- No "loop tuning UI" or operator-controlled tick rate. There is no tick to tune.
- No new top-level `GoalState` keys per product.

### Top risks

1. **Run-state enum convergence breaks existing rows.** Trip-wire: Wave 1 migration runs on a clone of cloud Supabase first. If `UPDATE agent_runs SET status = ...` on the existing 1+ rows produces a non-canonical value, the migration aborts. Mitigation: write the migration with an explicit value-mapping table, not a blanket cast.
2. **`graph.aget_state` performance on the heartbeat cron.** Trip-wire: p95 of the heartbeat cron run > 5 seconds with N=20 active runs. Mitigation: batch the snapshot fetches, or move from cron to an event emitted by each LangGraph node entry/exit (cheap, but more invasive).
3. **The "force resume" button enabling on a state that has no checkpoint to resume from.** LangGraph's checkpointer is created lazily; if the run never reached a checkpoint (failed in `planner` immediately) `aget_state` returns no `next`. Trip-wire: validator W1-T7 must include a "resume on never-checkpointed run" case. Mitigation: the handler treats this as a no-op and writes a clear `operator_alerts` row.

---

## 9. Appendix

### 9.1 ADRs (one-line summaries)

- **ADR-020** — Agent engine: LangGraph 1.x + deepagents (replaces Agno).
- **ADR-021** — Social platform stack + oneshot Zernio exit + capability sequencing.
- **ADR-022** — Sandbox: DockerSandbox core + E2B/Modal opt-in + Envoy egress allow-list.
- **ADR-023** — Browser: self-host Playwright + browser-use; Browserbase opt-in.
- **ADR-024** — LLM gateway: LiteLLM self-host, role-routed, pre-flight USD cap.
- **ADR-025** — Billing: v1 flat sub + daily USD cap; BYOK/PAYG v1.1.
- **ADR-026** — Memory: pgvector IVFFlat + Karpathy wiki; user vs shared split.
- **ADR-027** — Skills: Anthropic SKILL.md + 4-status lifecycle + concordance promotion.
- **ADR-028** — Observability: Langfuse self-host + OTel + 6-col `agent_runs` + Realtime.
- **ADR-029** — Image/video: in-house `MediaProvider`; fal/Runway BYOK + ComfyUI local.
- **ADR-030** — Deployment per phase + reusable build/run scripts.
- **ADR-031** — Capability doctrine: accelerators vs requirements + copy-content fallback.

### 9.2 External references

- LangGraph interrupts and resume API — [docs.langchain.com/oss/python/langgraph/interrupts](https://docs.langchain.com/oss/python/langgraph/interrupts).
- LangGraph persistence + `aget_state` — [LangGraph Persistence Guide](https://fast.io/resources/langgraph-persistence/) and [reference.langchain.com/python/langgraph/checkpoints](https://reference.langchain.com/python/langgraph/checkpoints).
- Inngest `step.waitForEvent`, UI-fired resume, timeouts — [inngest.com/docs/features/inngest-functions/steps-workflows/wait-for-event](https://www.inngest.com/docs/features/inngest-functions/steps-workflows/wait-for-event).
- Career-ops repo — modes / archetypes / A-F rubric / AI-edits-its-own-config — [github.com/santifer/career-ops](https://github.com/santifer/career-ops).
- LangGraph human-in-the-loop concepts (interrupt + Command(resume=)) — [langchain-ai.github.io/langgraph/concepts/human_in_the_loop/](https://langchain-ai.github.io/langgraph/concepts/human_in_the_loop/).

### 9.3 Files referenced in this design (absolute paths)

- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/agents/graph.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/agents/state.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/agents/planner.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/agents/observer.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/agents/critic.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/agents/learner.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/agents/coder.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/workflows/goal_activated.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/workflows/state.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/workflows/integrity_cron.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/inngest_handlers/skill_requested.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/tools/hitl/request_skill.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/tools/hitl/record_outcome.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/routes/goals.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/routes/goal.py`
- `/Users/prodigy/prodigy/social-agent/rova-agent/src/rova_agent/main.py`
- `/Users/prodigy/prodigy/social-agent/supabase/migrations/20260418120000_005_agent_runs.sql`
- `/Users/prodigy/prodigy/social-agent/supabase/migrations/20260418120100_006_agent_observations.sql`
- `/Users/prodigy/prodigy/social-agent/supabase/migrations/20260418120300_008_approval_queue.sql`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/10-architecture-v2.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/19-handoff.md`

---

**Recommended next step:** start Wave 1, ticket W1-T1 (run-state enum convergence). It is a prerequisite for every other Wave 1 ticket and shakes out the schema/TypedDict drift before any UI work begins. Route W1-T1 to `implementer` with the `Migration shape` table from Section 4.3 attached. Route W1-T6 (the `RunDetail` component) to a separate `implementer` thread in parallel only after W1-T2 lands the new columns.
