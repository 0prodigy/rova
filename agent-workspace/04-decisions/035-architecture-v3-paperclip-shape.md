# ADR-035 — Architecture v3, Paperclip-shape pivot

**Status:** DRAFT — pending vision sign-off (2026-05-01).
**Owner:** rova-planner.
**Depends on:** ADR-020 (engine — to be amended), ADR-022 (sandbox), ADR-024 (LLM gateway), ADR-026 (memory), ADR-027 (skills), ADR-028 (observability), ADR-030 (deployment), ADR-031 (capability doctrine).
**Companion ADRs:** ADR-036 (db tool + DDL), ADR-037 (UI primitives), ADR-038 (product bundle + Engine + tickets).

## Context

v2 (ADR-020 through ADR-031, 2026-04-25) chose LangGraph + deepagents Plan-and-Execute, four typed interrupts, an `approval_queue`, a per-run `agent_runs` row with six observability columns, and shipped Goalrunner as the first product. Three months in, three forces converge:

1. **The pattern that works.** Paperclip (paperclip.ing) demonstrates that heartbeat-driven wake, ticket-shaped work, append-only audit, per-agent budgets, and full observability cover the substantive surface of a generic agent platform without bespoke per-feature plumbing. Their pattern is right, our cloning would be wrong.
2. **The shape we need.** End-state is ~10 products, ~50 skills per product, single-tenant per Rova instance. The v2 multi-table per-feature model (separate `approval_queue`, separate `wait_reason` enum, separate four interrupt kinds) does not scale to 500 skills emitting 7 distinct shapes of human prompt.
3. **Portability we want.** Rova should be hireable as a BYO agent by Paperclip itself. This requires an Engine protocol that does not leak LangGraph or Inngest types. ADR-020 referenced `rova-agent/src/rova_agent/engine/protocol.py` but that file never existed — the abstraction has been aspirational for three months.

## Decision

**Rova v3 is a rules-driven, ticket-shaped, agent-native platform.** Patterns borrowed from Paperclip (heartbeat-driven wake, ticket queue, append-only audit, per-agent budgets, full observability), from OpenClaw (`SKILL.md` folders, already in v2 per ADR-027), and from `react-exe` (sandboxed component runtime for dynamic UI). The agent stays Python. The platform stays single-tenant per instance. The required path remains one LLM key + OSS self-host (per ADR-031 §0a).

The four ADRs in this set are accepted as a unit:

| ADR | Scope |
|---|---|
| ADR-035 (this) | Master pivot doctrine and cross-cutting decisions. |
| ADR-036 | System `db` tool and agent-DDL model. |
| ADR-037 | Dynamic UI components and HITL form primitives. |
| ADR-038 | Product bundle layout, ticket model, Engine protocol. |

### The 5-step rules loop

```
wake → claim → load context → act → record + sleep
```

Recommended; user-confirmable. The runtime substrate (Inngest cron, Postgres tickets) is already heartbeat-driven. ReAct or OODA on top creates two timing models. One trigger source means one boundary for the loop-stuck detector (§D7).

The ruleset is `system/rules.md` — a SKILL.md-style document loaded into every core-agent system prompt. Product bundles MAY ship a `rules.md` that **appends** (never replaces) to the system rules; the append happens at product activation per ADR-038 §B.

#### Alternatives considered

| Loop | Tradeoff | Status |
|---|---|---|
| ReAct (`observe → reason → act → record → reflect`) | Elegant, but overlays on heartbeat creating two clocks. | Rejected. |
| OODA (`orient → decide → act → review → write-back`) | Military framing, no advantage over heartbeat. | Rejected. |
| Heartbeat 5-step (above) | One clock, one trigger boundary. | Accepted. |

### System contract (Engine protocol)

A small Python `Protocol` at `rova-agent/src/rova_agent/engine/protocol.py` with `start / tick / resume / pause / cancel / snapshot`, emitting typed `EngineEvent`s and a `NextAction` enum. No LangGraph types in the surface, no Inngest types in the surface. Full spec in ADR-038 §A. The Rova-native engine wraps LangGraph; a future `RovaEngine` adapter exposed over the wire makes Rova hireable as a Paperclip BYO agent.

### DDL summary

The `db` tool runs DDL/DML against per-product schemas `ext_<product_slug>`. AST-parsed allow/deny via `pglast` (license caveat — see ADR-036 open questions). Auto-approved: `CREATE TABLE`, NULLable column adds, indexes, scoped DML. Gated (raises `enhancement` ticket): drops, truncates, type changes, NOT NULL adds without DEFAULT, cross-schema, large-row DML. `agent_ddl_log` is append-only with full statement text and before/after schema snapshots; revert is a new ticket. Full spec in ADR-036.

### Dynamic UI summary

Two separate primitives, two separate threat models:

- **Primitive A — `human_input_request`.** Pure JSON Schema, rendered with `@rjsf/core`. Zero code execution. Universal HITL form. The four typed interrupts from ADR-020 collapse into rows of this table.
- **Primitive B — `ui_components`.** TSX source, rendered via `react-exe` in `sandbox: true` iframe (no `allow-same-origin`, no parent DOM). Scopes: `system` (PR-only), `product` (bundle install), `user` (only `agent:ui-builder` writes; status starts `draft`).

Routine HITL goes through A — never B. Full spec in ADR-037.

### Product bundle summary

Fixed layout under `products/<slug>/`: `product.yaml`, `rules.md` (append), `skills/`, `tools/`, `scripts/install.py`+`uninstall.py`, `ui/*.tsx`, `migrations/`, `seeds/`. Install: file drop → registry → migrations → UI insert → skill index → tool register → install.py → active. Uninstall is archive (status flip), not drop; permanent removal is a separate human-approval ticket. Full spec in ADR-038 §B.

The generic ticket model (full spec in ADR-038 §C) replaces v2's `agent_runs.wait_reason` + `approval_queue` + four interrupt kinds with one `tickets` table and the type taxonomy `goal | task | human_input | enhancement | bug | observation | loop_stuck`. Sub-agent slugs are system-fixed in v3 — products bring skills, not workers.

### Migration summary

Most v2 ADRs and code paths are preserved unchanged (sandbox, gateway, memory, observability infrastructure, deployment scripts). ADR-020 is amended in place to drop deepagents and Plan-and-Execute, keep LangGraph as the checkpointer substrate, and finally introduce `engine/protocol.py`. The four typed interrupts collapse into `human_input_request` rows. Pre-pivot residue (Zernio era, image/video, archived plans) is moved to `agent-workspace/archive/2026-05-01/` per the migration plan at `agent-workspace/00-plan/v2-to-v3-migration-plan.md`.

## ADR amendments table

| ADR | Topic | Action under v3 |
|---|---|---|
| ADR-020 | Agent engine — LangGraph + deepagents | **AMEND**: drop deepagents + Plan-and-Execute; LangGraph kept as checkpointer; four interrupts collapse into `human_input_request`; `engine/protocol.py` becomes real. |
| ADR-021 | Social stack + Zernio exit | **ARCHIVE**: pre-pivot, no longer load-bearing. |
| ADR-022 | Sandbox | **KEEP** unchanged. |
| ADR-023 | Browser | **KEEP** unchanged (browser is a tool a product registers). |
| ADR-024 | LLM gateway | **KEEP** unchanged. |
| ADR-025 | Billing | **KEEP** unchanged. |
| ADR-026 | Memory + knowledge | **KEEP** unchanged. |
| ADR-027 | Skill registry + SKILL.md | **KEEP**; add `product_slug` FK on `skills` per ADR-038. |
| ADR-028 | Observability | **KEEP**; `agent_runs` keeps observability columns, lifecycle moves into `tickets`. |
| ADR-029 | Image / video | **ARCHIVE**: out-of-scope for v3. |
| ADR-030 | Deployment per phase | **KEEP** unchanged. |
| ADR-031 | Capability doctrine | **KEEP**; copy-content fallback restated as a `human_input_request` payload. |
| ADR-032 | Supabase free deployment | **KEEP** unchanged. |
| ADR-033 | GitHub PAT scopes | **KEEP** unchanged. |
| ADR-034 | Skill library vector dim | **KEEP** unchanged. |
| ADR-035 | This ADR | **NEW** master. |
| ADR-036 | DB tool + DDL | **NEW** companion. |
| ADR-037 | Dynamic UI + HITL | **NEW** companion. |
| ADR-038 | Product bundle + Engine + tickets | **NEW** companion. |

## Loop-stuck detector

Runs every Nth heartbeat per run; emits a `loop_stuck` ticket and pauses the run when ANY of:

- Same `(action_kind, action_args_hash)` repeated ≥ 5 times within 20 ticks.
- No `tickets.status` advance for any open ticket in the last 30 minutes wall-clock.
- Cost-per-progress regression: `delta(budget_usd_used) / delta(tickets.done)` over last hour exceeds product threshold.
- Wall-clock cap per ticket exceeded (default 4 hours, override per type).

Claimed by `agent:reviewer` (per ADR-038). Reviewer can: cancel the offending ticket, raise a `human_input` ticket, or rewrite the failing skill with reduced scope.

## Consequences

- The `tickets` table replaces three v2 mechanisms in one schema migration.
- v2 operator UI re-renders against the ticket model with one query shape; per-feature views are gone.
- Onboarding a new product becomes "drop a `products/<slug>/` directory, run install" — no platform code change.
- Engine portability becomes real: another orchestrator can drive Rova by speaking the protocol.
- The riskiest decision is the `db` tool. ADR-036's gates and audit log are the single point where that risk is concentrated.

## Open questions

1. `pglast` GPL-3.0 license boundary — see ADR-036 §Open questions.
2. Whether `system/rules.md` is loaded once at process boot or re-read per tick. Leaning toward boot-time load with an explicit `rules:reload` admin endpoint; revisit after first product ships a `rules.md` append.
3. The Paperclip-side `RovaEngine` adapter — packaging boundary unresolved (ADR-038 open questions).
4. Whether `agent_runs` and `tickets` of type `goal` are 1:1 (recommended) or N:1. Default 1:1; revisit if a goal can spawn parallel runs.

## References

- ADR-036, ADR-037, ADR-038 (companion specs).
- ADR-020 — agent engine (to be amended after this ADR set ships).
- Paperclip: https://paperclip.ing.
- OpenClaw / SKILL.md pattern: `agent-workspace/05-research/openclaw-and-karpathy-autoresearch.md` (per ADR-027).
- react-exe: https://github.com/vgulerianb/react-exe.
