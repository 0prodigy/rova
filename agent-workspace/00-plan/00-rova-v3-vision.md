# Rova v3 — Vision

**Status:** PROPOSED — pending sign-off 2026-05-01.
**Owner:** rova-planner.
**Reading time:** ~10 minutes.

> You are the architect. Agents are the builders.[^karimo]

## 1. One-sentence pitch

Rova is an agent-native platform where you describe a goal, drop product
files, and the agent does the rest.

## 2. What we are building

A single-tenant, OSS-self-hosted agent runtime that takes a natural-language
goal, decomposes it into tickets, and works them on a heartbeat clock.
Capabilities arrive as **product bundles** — directories the user drops onto
disk that bring skills, tools, UI, and migrations. The agent is given a `db`
tool with bounded write authority, two distinct UI primitives (one for forms,
one for components), and an Engine protocol that doesn't leak its host
runtime. Rova is portable enough to be hired as a worker by a parent agent.

What's different from v2:

- **Tickets replace `agent_runs.wait_reason`, `approval_queue`, and the four
  typed interrupts.** One table, one type taxonomy, one query shape for the
  operator UI.
- **The agent owns its data shape.** A `db` tool with AST-gated DDL writes
  into `ext_<product_slug>` schemas; destructive operations escalate as
  `enhancement` tickets.
- **Two UI primitives, not one.** Forms (JSON Schema, zero code) and
  components (sandboxed TSX) have different threat models; v3 stops pretending
  otherwise.
- **Products are file drops.** No platform code change to add or retire one.
- **The Engine protocol is real.** ADR-020 referenced
  `engine/protocol.py` for three months without it existing. v3 ships it.
- **Plan-and-Execute and deepagents are out.** LangGraph stays as a
  checkpointer substrate; the orchestration sits above it on the heartbeat.
- **One loop, one clock.** ReAct, OODA, and KARIMO's three-loop architecture
  are rejected as system patterns; one is preserved as planner behaviour.

## 3. Mental model

### Agent-as-OS

The core agent is the kernel: it owns the loop, the tool dispatcher, the
ticket claim semantics, and four sub-agent roles (`agent:planner`,
`agent:executor`, `agent:ui-builder`, `agent:reviewer`). System tools live
next to the kernel — `db`, files, shell, web. Skills and product-specific
tools install like apps: dropped into the filesystem, registered, available
to the agent on next tick. The agent's "memory" is Postgres: append-only
audit, append-only `tickets` history, append-only `agent_ddl_log`.

### Products-as-bundles

A product is a directory. The layout is fixed (per ADR-038 §B):

```
products/<slug>/
  product.yaml      rules.md            skills/<slug>/SKILL.md
  tools/*.py        scripts/install.py  scripts/uninstall.py
  ui/*.tsx          migrations/         seeds/
```

End-state targets ~10 products at ~50 skills per product, single-tenant per
Rova instance. `product.yaml` declares the slug, version, dependencies, and
optional `system_rules_append` path; `rules.md` appends to `system/rules.md`
when the product activates. Install is a lifecycle: file drop → registry
row → migrations → UI insert → skill index → tool register → `install.py` →
`active`. Uninstall is **archive, not drop**: data is preserved, the bundle
hides from retrieval. Permanent removal is its own approval ticket.

### BYO-portable

The orchestrator speaks an `Engine` protocol — `start / tick / resume /
pause / cancel / snapshot` — that emits typed `EngineEvent`s and a
`NextAction` enum. No LangGraph types in the surface. No Inngest types in
the surface. The Rova-native engine wraps LangGraph; a future `RovaEngine`
adapter exposes the same protocol over the wire so a parent agent (e.g.
Paperclip[^paperclip]) can hire Rova as a worker without knowing what's
underneath. Portability is a *first-class* requirement, not a future
refactor.

## 4. How it works

### 4.1 The loop

One loop. Five steps, universal across all sub-agents:

```
wake → claim → load context → act → record + sleep
```

What varies per role is the *content of step 4 (act)*:

| Role | Claims | Behaviour inside `act` |
|---|---|---|
| `agent:planner` | `goal` | KARIMO-flavoured `research → plan → emit tasks (in waves) → review`. Tickets ship a `wave` column; tasks in wave N must complete before wave N+1 fires.[^karimo] |
| `agent:executor` | `task` | Run skill / call tool / write to DB / emit child task or `human_input`. |
| `agent:ui-builder` | `task` (subtype `ui`) | Write a row into `ui_components` with `status = draft`. |
| `agent:reviewer` | `enhancement`, `bug`, `loop_stuck` | Approve/reject DDL, run `doctor` self-diagnostic, repair or rewrite a failing skill. |

**This is a clarification, not a reversal.** v3 already chose a single
heartbeat loop with no sub-agent specialization; what's new here is making
explicit that the *content* of `act` is allowed to vary per role.
KARIMO's three-loop pattern lives inside the planner's `act`, not above
the system.

Alternatives considered:

| Loop | Verdict |
|---|---|
| **Heartbeat 5-step (chosen).** One clock, one trigger boundary for the loop-stuck detector. | Accepted. |
| KARIMO three-loop as system pattern (Research→Plan, Tasks→Review, Orchestrate→Inspect). | Rejected as system-wide; adopted *only* as planner.act behaviour. |
| ReAct (`observe → reason → act → record → reflect`). | Rejected — overlays on heartbeat creating two clocks. |
| OODA (`orient → decide → act → review → write-back`). | Rejected — no advantage over heartbeat. |

### 4.2 Tickets are the only work-unit

One `tickets` table. One type enum: `goal | task | human_input |
enhancement | bug | observation | loop_stuck`. One status enum: `open |
claimed | in_progress | blocked | done | cancelled | loop_stuck`. Every
primitive that v2 modelled separately — interrupts, approvals,
observations — is now a row.

A six-line lifecycle for a typical run:

```
1. User submits goal G.                -> ticket(type=goal, status=open)
2. agent:planner claims G, emits 3 tasks (wave=0).
3. agent:executor claims T1, runs skill, emits human_input HI for missing field.
4. User submits HI; HI ticket -> done; T1 unblocks.
5. T1 -> done. Waves 1, 2 fire. Last task -> done. Goal -> done.
6. Audit log + ticket history are append-only and queryable.
```

### 4.3 The DB tool

The agent has DDL authority over `ext_<product_slug>` schemas only.
Denylisted schemas (`public, auth, storage, langfuse, langgraph,
pg_*, information_schema, …`) are unreachable; statements without a
schema qualifier are auto-rewritten to the calling skill's product
namespace, or rejected. Every statement parses through an AST allow/deny
policy backed by `pglast` (Python wrapper around libpg_query) — regex
scanners are explicitly out, they fail on quoted identifiers and DO blocks.

Auto-approved: `CREATE TABLE`, NULLable column adds, indexes, scoped DML.
Gated (raises an `enhancement` ticket and pauses the run): drops,
truncates, type changes, NOT NULL adds without DEFAULT, cross-schema DDL,
large-row DML, `CREATE EXTENSION`. Every accepted statement writes a row to
`agent_ddl_log` with the full statement text and pre/post schema snapshots.
There is no rollback primitive — a revert is a new ticket whose payload is
the inverse statement.

License caveat: `pglast` is GPL-3.0+, incompatible with closed
distribution. **Resolution: sidecar isolation via JSON-RPC now, in-tree
CFFI wrapper around libpg_query (BSD) before the first paying customer.**
The sidecar buys time without locking the choice.

### 4.4 Two UI primitives

**Primitive A — `human_input_request` (the form).** A row holds a JSON
Schema and a small `ui_hints` knob (field order, widget hints, columns,
submit label). Rendered with `@rjsf/core` (react-jsonschema-form). Zero
code execution: no script tag, no JSX, no `dangerouslySetInnerHTML`. The
schema is locked at request time; mutation creates a new row. The four
typed interrupts from v2 (intake / prereq_fix / approval / replan_confirm)
collapse into rows of this table; the distinction lives in the paired
`tickets.payload`, not in separate code paths. This is the universal HITL
primitive — one renderer, one threat model.

**Primitive B — `ui_components` (the dynamic component).** A registry of
TSX source plus `props_schema`, scoped `system | product | user`, with
`status draft | reviewed | published | deprecated`. Rendered by
`react-exe`[^reactexe] inside an iframe with `sandbox: true` — no
`allow-same-origin`, no parent DOM, no parent cookies, no parent
localStorage. Communication is `postMessage` only, against callbacks
declared in `props_schema`. Writes per scope: `system` is PR-only,
`product` ships in the bundle and reviewed at install, `user` is the only
table `agent:ui-builder` can write — and rows start `draft`, never
publishable without an approval ticket or a product-declared auto-promote
rule.

**Decision rule: if it could be a form, it's a form.** Primitive A is the
default; reaching for B requires a justification in the calling skill's
emit comment. Routine HITL goes through A — never B.

### 4.5 Loop-stuck detector and `doctor`

The detector runs every Nth heartbeat per run and emits a `loop_stuck`
ticket on any of: same `(action_kind, args_hash)` repeated ≥5 times in 20
ticks; no `tickets.status` advance for 30 wall-clock minutes; cost-per-
progress regression beyond the product threshold; per-ticket wall-clock
cap exceeded. Routes to `agent:reviewer`, who can cancel the offending
ticket, raise a `human_input`, or rewrite the failing skill with reduced
scope. Because the loop is single-clocked, there is exactly one place the
detector watches.

The `doctor` CLI command — inspired by KARIMO's self-diagnostic[^karimo]
— is a system tool routed to `agent:reviewer`. It walks: schema drift in
`ext_<slug>`, orphan tickets, stuck claims, budget reconciliation, missing
skill bindings. Operators run it; the agent runs it on suspicion.

### 4.6 Observability

Langfuse v3 self-hosted (per ADR-028, kept) traces every LLM call. Spans
attach `human_input_request_id` and `ui_component_id` where applicable.
Append-only audit log; append-only `tickets` history (status changes are
new rows, never overwrites); append-only `agent_ddl_log`. The control-
plane dashboard reads this through a GraphQL API — one query shape for the
ticket list, one for the run view, one for the DDL log. Per-feature views
from v2 are gone.

## 5. What products we will build

Three products are user-named anchors. The remaining seven are proposed by
the planner to span useful product shapes — **swap freely**. The point is to
exercise different combinations of (DB tool, browser, sandbox, HITL form,
component UI) so the platform finds its rough edges before scaling to ten.

Grouped under three taxonomies borrowed from ruflo's plugin
marketplace[^ruflo]:

### Career & Personal

**1. Goalrunner** *(anchor)* — career ops; "get me 10 interview calls" and
similar. Skills: portal-scan, profile-tailor, application-submit, follow-
up-tracker, interview-prep. Product UI: pipeline kanban (Primitive B,
scope=product). Likely first `ext_goalrunner` tables: `applications`,
`portal_runs`, `interview_threads`. Browser: yes (job portals); sandbox:
yes (resume render). Existing v2 work ports here.

**10. Personal CFO** — personal finance ops; ingest statements, categorize,
report weekly. Skills: bank-statement parser, category classifier, alert
rules generator, weekly-report compiler, anomaly flagger. Product UI:
spending dashboard (Primitive B, scope=product) with category drilldown.
Likely first `ext_personal_cfo` tables: `transactions`,
`category_overrides`, `monthly_summaries`. Browser: no; sandbox: yes (PDF
parsing).

**9. Course Builder** — turn raw notes, PDFs, and video transcripts into a
structured course with quizzes. Skills: chunker, learning-objective
extractor, quiz generator, slide compiler, transcript ingester. Product
UI: lesson outliner + quiz preview (Primitive B, scope=product). Likely
first `ext_course_builder` tables: `source_documents`, `learning_units`,
`quiz_items`. Browser: no; sandbox: yes (compilation).

### Creator & Growth

**2. Creator** *(anchor)* — brand collaborations and content scheduling.
Skills: brand-match scorer, pitch-message drafter, rate-card builder,
post-scheduler, performance-pull. Product UI: collab pipeline (Primitive
B, scope=product) and rate calculator. Likely first `ext_creator` tables:
`collab_opportunities`, `pitch_threads`, `scheduled_posts`. Browser: yes
(platform OAuth flows); sandbox: optional. Pre-pivot partial UI under
`app/src/app/creator/` is delete-or-port pending the migration plan
decision.

**3. Launchpad** *(anchor)* — product launches end-to-end: Google Search
Console registration, Product Hunt submission, app-store listing, SEO
setup, launch-day comms. Skills: domain-verifier, listing-drafter, SEO-
audit, hunt-day-coordinator, asset-checklist. Product UI: launch checklist
(Primitive B, scope=product) with go/no-go gating. Likely first
`ext_launchpad` tables: `launch_runs`, `listing_submissions`,
`seo_audits`. Browser: yes (every console / portal); sandbox: yes (asset
generation).

**5. Outreach** — cold outreach campaigns. Skills: lead enrichment,
message tailoring, follow-up sequencing, reply classifier, deliverability
guard. Product UI: campaign monitor (Primitive B, scope=product). Likely
first `ext_outreach` tables: `campaigns`, `leads`, `message_threads`.
Browser: optional (LinkedIn enrichment); sandbox: minimal.

### Knowledge & Sales Ops

**4. Researcher** — deep research with cited synthesis. Skills: web
search, PDF ingest, citation tracker, structured-output writer, source-
deduplicator. Product UI: report viewer (Primitive A heavy: most outputs
are forms over the citation index). Likely first `ext_researcher` tables:
`research_runs`, `sources`, `citations`. Browser: light (web fetch is a
tool); sandbox: yes (PDF parse). **The smallest viable product** — exactly
why M2 picks it.

**6. DealFlow** — sales pipeline ops. Skills: CRM sync, stage advance
rules, next-action suggester, contract drafter, deal-room summarizer.
Product UI: pipeline board (Primitive B, scope=product). Likely first
`ext_dealflow` tables: `deals`, `stage_history`, `next_actions`. Browser:
optional (web CRMs); sandbox: yes (contract render).

**7. Inbox** — email triage and reply drafts. Skills: classifier,
importance scorer, draft generator, schedule extractor, thread summarizer.
Product UI: triage queue (Primitive A heavy — most actions are
"approve draft / reschedule / archive" forms). Likely first `ext_inbox`
tables: `messages`, `triage_decisions`, `draft_replies`. Browser: no
(IMAP/Graph tool); sandbox: minimal.

**8. Broker** — RFP / contract intake and reply drafts. Skills: PDF
parser, term extractor, redline drafter, calendar booker, eligibility
checker. Product UI: term-comparison view (Primitive B, scope=product).
Likely first `ext_broker` tables: `rfps`, `extracted_terms`,
`redline_drafts`. Browser: no; sandbox: yes (PDF + redline render).

## 6. What we keep, what we cut

Detailed in `agent-workspace/00-plan/v2-to-v3-migration-plan.md`. Summary:

- **Keep:** `rova-agent` core source (`llm.py`, `db.py`, `inngest_client`,
  `byok`, `embeddings`, `settings`, `events`, `main`); Supabase wiring in
  `app/src/utils/supabase/`; the four 2026-05-01 Postgres migrations; the
  compose stack (Postgres, Redis, Inngest, LiteLLM, Langfuse, Playwright,
  Envoy); ADRs 022, 024, 025, 026, 027, 028, 030, 031, 032, 033, 034.
- **Amend in place (follow-up delegation):** ADR-020 — drop deepagents,
  drop Plan-and-Execute, LangGraph kept as checkpointer only, Engine
  protocol file finally exists, four typed interrupts collapse into
  Primitive A.
- **Archive (pending user approval):** ADR-021 (Zernio exit), ADR-029
  (image/video, out-of-scope), the old `EXECUTION-PLAN-v3.md`, three
  `CONCLUSION-2026-04-25*.md` snapshots, `PROGRESS.md`.
- **Delete (pending user approval):** the prior archive
  `agent-workspace-archive-2026-04-25/`, pre-pivot UI tabs
  (`app/src/app/jobright/`, `app/src/app/creator/` — verify before delete),
  `app/extension-chrome/`, `MARKET-VALIDATION-AND-PLAN.md`,
  `agent-workspace/career-ops-imports/` (some files plausibly seed
  Goalrunner — confirm migration vs delete).

No `mv` or `rm` happens until the user approves; the migration plan is the
record, not the action.

## 7. How we ship it

Milestones in dependency order. No dates.

- **M0 — design accepted.** This document signed off. ADRs 035, 036, 037,
  038 flip from DRAFT to ACCEPTED. Migration plan accepted.
- **M1 — skeleton.** Schema migrations land for `tickets`,
  `human_input_request`, `ui_components`, `agent_ddl_log`, the `products`
  registry, and the `ext_<slug>` lifecycle. `system/rules.md` and
  `system/agents.yaml` exist. `rova-agent/src/rova_agent/engine/protocol.py`
  exists. ADR-020 is amended in a separate commit referencing ADR-035.
- **M2 — first reference product: Researcher.** It exercises DB tool, HITL
  forms, no sandbox/browser dependency, ships in days not weeks. Goalrunner
  ports to a product bundle in M3, not M2 — porting existing v2 work is
  larger surface than starting clean.
- **M3 — port Goalrunner.** Ship Personal CFO or Inbox second (both are
  HITL-heavy and exercise the form primitive at volume).
- **M4 — Creator.** First product UI component (Primitive B, scope=
  product) lands here.
- **M5 — fourth product.** GraphQL dashboard hardened end-to-end against
  four live products.
- **Beyond M5:** the rest of the ten at one-per-iteration cadence.
  Federation, queen-led swarms, and ReasoningBank-style trajectory capture
  are deferred indefinitely; the data has to justify them first.[^ruflo]

## 8. Open questions

From ADR-035 §Open questions:

1. `pglast` GPL-3.0 boundary — tracked; sidecar now, CFFI before paying
   customer. Final license-counsel review pending.
2. `system/rules.md` load semantics — boot-time load vs per-tick re-read.
   Leaning boot-time + an explicit `rules:reload` admin endpoint; revisit
   after the first product ships a `rules.md` append.
3. Paperclip-side `RovaEngine` adapter packaging boundary — own repo vs
   Paperclip-side package. Defer until a concrete integration ticket.
4. `agent_runs` ↔ `tickets` of type `goal` cardinality — default 1:1;
   revisit if a goal can spawn parallel runs.

Surfaced while writing:

5. Auto-promote rule grammar for `ui_components` scope=user (ADR-037
   §Open questions). JSONLogic on `props_schema` is the leading candidate;
   defer to first product needing it (likely Personal CFO).
6. `product.yaml.depends_on` semantics — install ordering only, or also
   runtime gate (cannot activate B if A is archived) (ADR-038 §Open
   questions). Leaning both; defer to first multi-bundle install.
7. KARIMO's wave column on `tickets` — is the schema column named `wave
   int` or modelled as a `(parent_id, sequence)` tuple? Recommend an
   explicit `wave int NOT NULL DEFAULT 0` for query simplicity. Surfaced
   during this write-up; not yet in any ADR.

## 9. Deeper reference

- `agent-workspace/04-decisions/035-architecture-v3-paperclip-shape.md` —
  master pivot doctrine.
- `agent-workspace/04-decisions/036-system-db-tool-and-ddl-model.md` —
  schema isolation, AST allow/deny, DDL audit, GPL caveat.
- `agent-workspace/04-decisions/037-dynamic-ui-and-hitl-forms.md` —
  Primitive A (forms), Primitive B (sandboxed components).
- `agent-workspace/04-decisions/038-product-bundle-and-byo-agent-contract.md`
  — bundle layout, ticket model, Engine protocol, sub-agent slugs.
- `agent-workspace/00-plan/10-architecture-v3.md` — live architecture
  reference, kept current as the ADRs evolve.
- `agent-workspace/00-plan/v2-to-v3-migration-plan.md` — keep / amend /
  archive / delete inventory.

---

**Status:** PROPOSED — pending sign-off 2026-05-01. Once signed: ADRs
035–038 flip to ACCEPTED, ADR-020 is amended, and M1 implementation
tickets are issued.

[^karimo]: KARIMO (https://github.com/opensesh/KARIMO) is a PRD-driven
Claude Code harness. v3 borrows three things: the three-loop pattern as
*planner.act* behaviour (not as a system loop), wave-based parallel task
execution, and the `doctor` self-diagnostic command. Federation and
multi-agent topologies are not borrowed.

[^paperclip]: Paperclip (https://paperclip.ing) demonstrated the
heartbeat-driven, ticket-shaped, append-only-audit pattern that v3
adopts as substrate. We borrow the pattern; we do not clone the product.

[^reactexe]: react-exe (https://github.com/vgulerianb/react-exe) is the
sandboxed-iframe component runtime backing Primitive B. Chosen over
react-live for the out-of-the-box sandbox guarantee.

[^ruflo]: Ruflo (https://github.com/ruvnet/ruflo) contributed two ideas:
plugin-marketplace categorization (used here as a navigation taxonomy
over the ten products), and the background-worker pattern (already in v3
as `agent:reviewer` — alignment, not new). ReasoningBank-style
trajectory capture is noted and deferred. Federation, queen-led swarms,
and 100-agent topologies are explicitly rejected — Rova is single-tenant
per ADR-035.
