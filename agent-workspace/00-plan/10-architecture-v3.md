# Rova Platform — Architecture v3

**Status:** LIVE as of 2026-05-01. Supersedes `10-architecture-v2.md` as the architectural reference. The v2 file is retained in place as historical diff context — do not delete.

**Pivot thesis:** Rova v3 is a **rules-driven, ticket-shaped, agent-native platform**. Patterns borrowed from Paperclip (heartbeat wake, ticket queue, append-only audit, per-agent budgets, full observability), from OpenClaw (`SKILL.md` folders, already in v2 per ADR-027), and from `react-exe` (sandbox iframe runtime for dynamic UI). The agent stays Python. The platform stays single-tenant per Rova instance. End-state ≈ 10 products × ≈ 50 skills/product.

Per ADR-035, ADR-036, ADR-037, ADR-038.

---

## 0. Non-negotiable invariants

### 0a. Single LLM key, OSS self-host (per ADR-031 §0a)

The required path boots and completes a goal with one LLM API key plus the OSS stack: Postgres, Redis, Inngest OSS, LiteLLM self-host, self-hosted Langfuse, Playwright worker, Envoy egress proxy. Paid vendors are opt-in per product.

### 0b. Single-tenant per instance

Rova runs single-tenant. The privacy boundary is the deployment, not row-level. RLS exists on the few cross-user shared tables (per ADR-026, ADR-027) but is not load-bearing for the agent-owned namespace. Schema isolation per product (`ext_<product_slug>`) is the boundary, per ADR-036.

### 0c. Agent-portable

The Rova engine implements the `Engine` protocol from ADR-038 §A. No LangGraph types and no Inngest types appear in the protocol surface. Rova must be portable enough that Paperclip itself could "hire" Rova as a BYO agent — that constraint is the test for any new abstraction added near the engine.

### 0d. Full observability (per ADR-028)

Every tick writes `{thought, action, outcome}` in the same transaction as its side effect. Langfuse self-host is the trace surface. Every ticket transition writes a row. Every DDL writes to `agent_ddl_log` (per ADR-036). The loop-stuck detector reads only from these append-only sources.

### 0e. Capability doctrine (per ADR-031)

Platforms are accelerators, not prerequisites. Every product produces a `copy_payload` fallback so a goal completes with zero platforms connected. Loud failure on degradation; silent fallback is a review-blocker.

---

## 1. Product shape

- **Rules + tickets + skills + tools** is the universal shape.
- **Bundles** ship as `products/<slug>/` directories per ADR-038 §B. ~10 products end-state, ~50 skills per product.
- A product owns: a `rules.md` append, a `skills/` library, a `tools/` set, a `migrations/` set, a `seeds/` set, a `ui/` set (becomes `ui_components` rows scope=product), an `install.py` and `uninstall.py`.
- Products **do not** ship new sub-agent slugs (per ADR-038 §D). The four v3 sub-agent slugs are fixed: `agent:planner`, `agent:executor`, `agent:ui-builder`, `agent:reviewer`.
- v3 first products: Goalrunner (carries forward from v2) and one second product TBD by P2.

---

## 2. High-level system

```
┌──────────────────────────────┐     ┌────────────────────────────┐
│  Control plane               │     │  Data plane                │
│  Next.js + GraphQL read      │◄───►│  rova-agent (FastAPI)      │
│  Auth, dashboard, ticket UI, │     │  Engine protocol +         │
│  HITL forms (rjsf),          │     │  LangGraph checkpointer    │
│  ui_components iframe host   │     │  Per-tick DockerSandbox    │
└─────────┬────────────────────┘     └──────────┬─────────────────┘
          │                                     │
          └───── Inngest heartbeat (cron) ──────┘
                            │
            ┌───────────────┴────────────────┐
            │  Shared services (OSS)         │
            │  LiteLLM self-host (ADR-024)   │
            │  Langfuse self-host (ADR-028)  │
            │  Postgres (Supabase or self)   │
            │  Redis                         │
            │  Playwright worker (ADR-023)   │
            │  Envoy egress (ADR-022)        │
            └────────────────────────────────┘
```

**Control plane**: Next.js (per `app/`). Reads via GraphQL or PostgREST. Renders ticket lists, HITL forms (Primitive A), and `ui_components` (Primitive B in iframe). Does not own loop state.

**Data plane**: `rova-agent` FastAPI service. Implements the Engine protocol; LangGraph is the substrate it wraps. One Inngest cron function per Rova instance reads tickets and calls `engine.tick`.

**Shared services**: unchanged from v2. LiteLLM is the sole outbound LLM egress. Langfuse self-host owns traces. Envoy enforces per-run egress allow-list on the sandbox.

---

## 3. The 5-step rules loop (per ADR-035)

```
wake → claim → load context → act → record + sleep
```

| Step | What happens |
|---|---|
| **wake** | Heartbeat fires; Inngest cron invokes the Rova handler. |
| **claim** | Worker picks the next eligible ticket via the optimistic claim (per ADR-038 §E). |
| **load context** | `system/rules.md` + active product `rules.md` appends + ticket payload + memory hits + skill retrieval. |
| **act** | Engine `tick` runs; agent emits action; sandbox or tool dispatcher executes. |
| **record + sleep** | Outcome written to `tickets.result` and observability tables; ticket transitions; engine returns `NextAction` (`SLEEPING`, `AWAITING_INPUT`, `DONE`, `FAILED`). |

ReAct and OODA were considered and rejected (per ADR-035 §loop alternatives) — they overlay a second clock on top of the heartbeat.

---

## 4. Subsystems mapped

### 4.1 Engine (per ADR-038 §A)

`rova-agent/src/rova_agent/engine/protocol.py` defines `Engine`, `EngineEvent`, `NextAction`. The Rova-native implementation wraps LangGraph 1.x as the checkpointer. The protocol surface has no LangGraph types.

### 4.2 Ticket store (per ADR-038 §C)

One `tickets` table. Type taxonomy: `goal | task | human_input | enhancement | bug | observation | loop_stuck`. Replaces v2's `agent_runs.wait_reason` + `approval_queue` + four typed interrupts in one schema.

### 4.3 Skill registry (per ADR-027)

Anthropic SKILL.md folders. Bundles ship `skills/<slug>/`; they are indexed at install. Status lifecycle (`generated | reviewed | promoted | deprecated`) and scope (`user | shared`) unchanged. New: `product_slug` FK so retrieval respects bundle namespacing.

### 4.4 Product registry (per ADR-038 §B)

`products` table. Status lifecycle (`installing | active | archived`). Install is file-drop + lifecycle steps. Uninstall is archive-not-drop. Permanent removal is a separate human-approval ticket.

### 4.5 Dynamic UI (per ADR-037)

Two primitives: `human_input_request` (rjsf, zero code) and `ui_components` (react-exe sandbox iframe). Routine HITL goes through Primitive A always. Primitive B for dashboards, widgets, and `agent:ui-builder` per-user views.

### 4.6 DB tool with DDL (per ADR-036)

System tool. Per-product schema `ext_<product_slug>`. AST policy via `pglast` (license caveat in open questions). Auto-approved subset: `CREATE TABLE`, NULLable column adds, indexes, scoped DML. Gated subset raises `enhancement` ticket. `agent_ddl_log` is append-only with full statement + before/after schema snapshots. Forward-only — revert is a new ticket.

### 4.7 Loop-stuck detector (per ADR-035 §loop-stuck)

Runs every Nth heartbeat. Triggers on action repetition, ticket-state stagnation, cost-per-progress regression, or wall-clock cap. Emits `loop_stuck` ticket; claimed by `agent:reviewer`.

### 4.8 Memory and knowledge (per ADR-026)

User-private (`user_memory_short`, `user_memory_long`, per-user wiki) + shared (`shared_knowledge`, `shared_skills`, shared wiki). Promotion gate unchanged. Skill registry's `shared` scope IS `shared_skills`.

### 4.9 Observability (per ADR-028)

Langfuse self-host. `agent_runs` retains its observability columns; goal lifecycle moves into `tickets`. Realtime channel-per-run still drives the operator UI.

### 4.10 BYO-agent contract (per ADR-038 §A)

The Engine protocol is the contract. A future `RovaEngine` adapter exposed over the wire makes Rova hireable as a BYO agent by Paperclip or any orchestrator that speaks the protocol. Packaging boundary unresolved (open question on ADR-038).

### 4.11 Sandbox, browser, gateway, billing, deployment

Unchanged from v2. ADR-022, ADR-023, ADR-024, ADR-025, ADR-030 carry forward as written.

---

## 5. Reference sequence — user submits a goal

1. User submits a goal in the dashboard. Control plane writes a `tickets` row with `type='goal'`, `parent_id=NULL`, `status='open'`, `assignee=NULL`.
2. Heartbeat fires. The Inngest function reads open tickets and calls `engine.tick(run_id)`.
3. `agent:planner` claims the `goal` ticket (per ADR-038 §D). Loads `system/rules.md` + active product `rules.md` appends + the goal payload.
4. Planner emits `task` tickets as children of the goal (`parent_id` set), assigns `agent:executor` slugs, sets `budget_usd_cap` and `ticks_cap` per task.
5. If the planner needs missing input, it emits a `human_input` ticket and a paired `human_input_request` row (Primitive A). The planner ticket transitions to `blocked`. Engine returns `AWAITING_INPUT`.
6. User submits the form. Control plane writes `submitted_payload`, flips `human_input` ticket to `done`, unblocks the parent. Heartbeat resumes.
7. Per task: `agent:executor` claims, runs skills against tools (sandbox, browser, db, http). LLM calls go through LiteLLM (per ADR-024). Each tick writes `{thought, action, outcome}` and updates the ticket.
8. If a skill needs a new column, it calls the `db` tool. Auto-approved class lands in `ext_<product>`; gated class emits an `enhancement` ticket and the task blocks until reviewer approves.
9. If a per-product dashboard is needed, `agent:ui-builder` claims a `task` of subtype `ui` and writes a `ui_components` row at `scope=user, status=draft`. Promotion to `published` follows ADR-037.
10. Loop-stuck detector runs every Nth heartbeat. On trigger, emits `loop_stuck` ticket; `agent:reviewer` claims it and acts.
11. Goal completes when KPI condition satisfied or user cancels. Goal ticket flips to `done`; Engine returns `DONE`. Heartbeat stops invoking ticks for the run.

---

## 6. Out-of-scope for v3

- Multi-tenancy across products inside one Rova instance (single-tenant per instance is the v3 boundary).
- Compute-tier selection UI (architecture supports; deferred).
- Public skill marketplace UI.
- BYOK + PAYG billing UI (carried over from v2 §6, still deferred).
- Image / video media generation (per ADR-029 archived under v3).
- New sub-agent slugs per product (v3.1 review, see ADR-038).

---

## 7. Living conventions

- Every ticket has `budget_usd_cap` and `ticks_cap` set explicitly. Unbounded tickets are review-blockers.
- Every outbound side effect is idempotent by `(ticket_id, action_kind, action_args_hash)`.
- Every LLM call carries `x-rova-run-id`, `x-rova-user-id`, `x-rova-role` and goes through LiteLLM.
- Every DDL goes through the `db` tool. Direct SQL execution from skill code is a review-blocker.
- Every HITL prompt is a `human_input_request` row. Bespoke modal forms are a review-blocker.
- Every dynamic component renders in the sandbox iframe. Unsandboxed `ui_components` rendering is a review-blocker.
- Every product bundle ships under `products/<slug>/` per ADR-038 §B. Out-of-tree product code is a review-blocker.
