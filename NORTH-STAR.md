# NORTH-STAR.md — Rova

## Read me first (for any new session)

If you're starting cold, read this whole file before doing anything else. Do not re-architect. Do not spawn new ADRs. The phase plan below is the truth. Update §Phase tracker after every shipped slice.

## Vision

Rova is a personal product factory. The user is a solopreneur who ships autonomous-AI services in domains where domain expertise is the moat — SEO, finance, law, content, career, etc. Each product is a directory under `products/<slug>/` of skills + tools + prompts + UI; the engine runs them. One LLM key plus the OSS self-host stack is enough to operate the required path. Single tenant per Rova instance.

## Moat & IP

- **The core engine.** Heartbeat clock + tickets + skills + tools + memory + first-class capabilities (LLM, web scrape, browser, files, DB record/query, HITL forms, observations + retrieval, judge benchmarking). Reliable, resumable, observable, single-tenant.
- **The productizing pattern.** A new domain product (`products/<slug>/`) is a drop of skills, prompts, tools, migrations, and UI components. Days to ship, not months. The factory — not any single product — is the durable IP.

## Non-negotiable rules

- Never re-architect. The phase plan below is the truth.
- Never add a new ADR without explicit user permission. ADRs 035–038 are reference and stay DRAFT.
- Reuse mature OSS where it fits; copy patterns/code with attribution per `PRINCIPLES.md §4` when reuse isn't a fit.
- Single-tenant per Rova instance. Multi-company is Paperclip's job, not ours.
- Burn dead code inline as new structure lands. No separate "cleanup phase."
- Subagents must read this file before substantive work and re-anchor their understanding of moat, phase, and decisions.

## Decisions ledger

| Date | Decision | Choice | Reason |
|---|---|---|---|
| 2026-05-01 | Web scraping | Crawl4AI (Python-native, Apache-2.0). | Python-native fit, mature. |
| 2026-05-01 | Shared memory | `agent_observations` + pgvector retrieval. | Real learn-and-reuse loop; pgvector already in stack. |
| 2026-05-01 | v3 ADRs (035–038) | Reference, not deliverable. Stay DRAFT until a phase needs them. | The ADR-cycle is the failure pattern we are exiting. |
| 2026-05-01 | Code burn vs keep | Burn product layers, keep infra. Done inline as part of Phase 0 build, not a separate cleanup phase. | Avoids another refactor-before-shipping cycle. |

## First-class engine capabilities + chosen libraries

| Capability | Library | Status |
|---|---|---|
| LLM gateway | LiteLLM (self-host, ADR-024) | in-stack |
| Web scrape | Crawl4AI | to-add (Phase 0) |
| Browser | Playwright | in-stack |
| Files / blobs | Supabase Storage | in-stack |
| DB record/query (typed, implicit) | asyncpg + psycopg | in-stack |
| HITL forms | JSON Schema + `@rjsf/core` | in-stack |
| Memory + retrieval | `agent_observations` + pgvector | in-stack |
| LLM-judge benchmarking | LiteLLM + custom judge prompts | to-add (Phase 1) |
| Background heartbeat | Inngest OSS (ADR-026) | in-stack |
| Image / video generation | — | deferred (PoC #2) |

## Stuck-loop & shared learning

Subagents must not relearn the same fix twice. Two file-based primitives drive this — no DB dependency, just the filesystem.

- **`.rova/learnings.jsonl`** — append-only JSONL log. One line per attempt at a known-pain operation. Schema: `{ts, agent_slug, task_kind, task_signature, outcome, what_worked|what_failed, fix_applied, notes}`. `task_kind` is a short slug (`server-start`, `migration-apply`, `e2e-with-cookies`, `typescript-fix`, etc.). `task_signature` is a normalized hash of the inputs (env, paths, error pattern) so retrieval is targeted, not "all server-start attempts ever."
- **`.rova/runbooks/<task-slug>.md`** — distilled runbook per known-pain operation. Curated. Subagents read these before attempting the operation, append observations to the JSONL on completion, and propose runbook updates when a new fix proves repeatable.
- **Stuck-loop guard.** If the same `(action, error)` repeats ≥ 3 times in one subagent session: stop, append a failure observation to `learnings.jsonl`, and surface to the orchestrator with what was tried and what's already in the runbook. No fourth attempt at the same fix.

Operations with runbook stubs in Phase 0: `server-start`, `migration-apply`, `e2e-with-cookies`. Stubs say "no learnings yet — populate as you go." This is a working filesystem mechanism, not aspirational; `rova-implementer` and `rova-debugger` enforce it.

## Phase tracker

Phases run in dependency order. No dates. Update each subsection after every shipped slice.

### Phase 0 — PoC #1 SEO Auditor

- **Status:** done
- **Entry criteria:** This file exists and CLAUDE.md is rewritten. `rova-implementer` and `rova-debugger` subagents anchored.
- **Exit criteria:**
  - [x] One product (SEO Auditor) runs end-to-end on the current `.env`.
  - [x] Backend skills + dev CLI + tiny Next.js page wired.
  - [x] Dead code burned inline: `app/src/app/jobright/`, `app/src/app/creator/`, `app/src/app/goalrunner/`, `app/extension-chrome/`, `agent-workspace-archive-2026-04-25/` (after user approval per migration plan).
  - [x] Crawl4AI added; license verified Apache-2.0.
  - [x] One real audit produced for one real domain.
- **Last update:** 2026-05-01 — Slice 0d — `/audits` and `/audits/[id]` pages rendering live findings + action plan. Phase 0 complete.

### Phase 1 — Engine extraction + PoC #2 CareerOps

- **Status:** in progress (Slice 1c shipped)
- **Entry criteria:** Phase 0 exit criteria all checked.
- **Exit criteria:**
  - [x] PoC #1 refactored into `system/` (engine) + `products/seo-auditor/`.
  - [x] `products/<slug>/` layout proves itself (SKILL.md frontmatter, typed helpers, ext schema lifecycle).
  - [x] PoC #2 (CareerOps) half-built; gaps in the engine surfaced and patched.
  - [x] Shared memory `agent_observations` writes live and exercised by both products.
  - [ ] `agent_memory_long` pgvector retrieval live (writes ship in 1c via no-embedding fallback because Gemini key is invalid; retrieval and re-embed cron pend on key rotation in 1d).
  - [x] LLM-judge benchmarking harness wired.
- **Last update:** 2026-05-02 — Slice 1c — engine completeness. system/ widened with `pricing` (PricingMode), `memory` (record_observation, record_learning, retrieve_similar — wraps existing rova_agent.memory.store), `blobs` (Supabase Storage put/signed_url), `run` (open_run/close_run for `agent_runs`), `plugins` (generic per-kind loader: discover/load/load_manifest), `judge` (single-function LLM-judge). Cloud Supabase baseline migration (001-004) finally applied (had not been before this slice). PoC #2 CareerOps shipped (replaces Content Creator): 5 skills (`resume-parse`, `find-jobs`, `score-match`, `tailor-resume`, `ats-score`); 5 sources (`url_paste` + `greenhouse` functional, `naukri` + `ashby` + `lever` skeletons raising `SourceError(kind=not_implemented)`); 6-table `ext_career_ops` schema; HTML resume template (Letter, Playwright HTML→PDF); plain `/career-ops` UI (HTML form + sync POST runner via subprocess). SEO Auditor backported: writes ONE observation + ONE learning + ONE judge sample at audit-finalize. Benchmark seed run on `test_candidate_resume.pdf`: 11 jobs (1 url_paste + 10 greenhouse), 11 matches scored, 2 tailored, 2 ATS-scored; cross-product memory verified (career-ops + seo-auditor each writing to `agent_runs`, `agent_observations`, `agent_memory_long`); 0 LiteLLM 4xx/5xx; pytest 297/297; npm build green. Open issues for Slice 1d: invalid Gemini key → embeddings 401 (memory rows currently NULL-embedding via fallback path; needs key rotation + re-embed cron), PostgREST schema-exposure for ext_career_ops (deferred via subprocess UI), Inngest wiring per product run, HITL JSON-Schema forms.

### Phase 2 — Frontend

- **Status:** not started
- **Entry criteria:** Phase 1 exit criteria all checked.
- **Exit criteria:**
  - [ ] Real chat intake flow.
  - [ ] Dynamic JSON-Schema forms (Primitive A) rendering against live HITL requests.
  - [ ] One product dashboard live.
  - [ ] Supabase auth, single-user.
  - [ ] Pre-pivot routes fully retired.
- **Last update:** 2026-05-01 — not started.

### Phase 3 — Landing + first sale

- **Status:** not started
- **Entry criteria:** Phase 2 exit criteria all checked.
- **Exit criteria:**
  - [ ] Marketing page + pricing live.
  - [ ] Payment (Razorpay or Stripe — both already in v2) wired end-to-end.
  - [ ] Basic analytics (PostHog or equivalent) live.
  - [ ] At least one product sold to a paying user.
- **Last update:** 2026-05-01 — not started.

### Phase 4+ — Add products

- **Status:** not started
- **Entry criteria:** Phase 3 exit criteria all checked.
- **Exit criteria:** Per product — drop a directory under `products/<slug>/`, ship in days.
- **Last update:** 2026-05-01 — not started.

> **How to update this section.** After every shipped slice, update the phase status, tick exit-criteria checkboxes, and bump the last-update date. One commit per update. Do not re-tone the surrounding prose; only edit the status, checkboxes, and date.

## Product roster

**Phase 0/1 PoCs (committed):**

- **SEO Auditor** — first PoC (Phase 0). Crawl + audit a domain; produce a structured report. Exercises LLM, web scrape, DB record/query, HITL forms.
- **CareerOps** — second PoC (Phase 1). Resume parsing, job sourcing, match scoring, resume tailoring, ATS scoring. Exercises files/blobs (PDF resume in/out), pluggable sources (job-source plugin kind), shared memory + judge benchmarking, and proves the `products/<slug>/` factory pattern with a domain disjoint from SEO. Forces engine completeness for product velocity.

**Future candidates (swap freely as the user picks):**

- Content Creator — video/photo generation pipeline; deferred from PoC #2.
- Finance / Personal CFO — bank-statement ingest, categorize, weekly reports.
- Researcher — deep research with cited synthesis (smallest viable product shape).
- Outreach — cold campaigns, lead enrichment, deliverability guard.
- Inbox — email triage, draft replies, schedule extraction.
- DealFlow — sales pipeline, stage advance, contract drafting.
- Broker — RFP intake, term extraction, redline drafting.
- Course Builder — notes/PDFs/transcripts → structured course + quizzes.
- Law / Personal counsel — contract review, term comparison, redlines.

## What we keep, what we cut

Detail in `agent-workspace/00-plan/v2-to-v3-migration-plan.md`. Summary:

**Keep (infra, not products):**
- `rova-agent` core source (`llm.py`, `db.py`, `inngest_client`, `byok`, `embeddings`, `settings`, `events`, `main`).
- `app/src/utils/supabase/` wiring.
- 2026-05-01 Postgres migrations.
- Compose stack: Postgres, Redis, Inngest, LiteLLM, Langfuse, Playwright, Envoy.
- ADRs 022, 024, 025, 026, 027, 028, 030, 031, 032, 033, 034.

**Burn inline during Phase 0 (after user approval per migration plan):**
- `app/src/app/jobright/`, `app/src/app/creator/`, `app/src/app/goalrunner/` — pre-pivot UI tabs.
- `app/extension-chrome/` — pre-pivot Chrome extension.
- `agent-workspace-archive-2026-04-25/` — pre-pivot Zernio era, second archive.
- `MARKET-VALIDATION-AND-PLAN.md` — Zernio-era market doc.
- `agent-workspace/career-ops-imports/` — pre-v3 data dump (some files may seed `products/goalrunner/seeds/`; confirm before delete).

**Reference only, do not cite as source of truth:**
- ADRs 035–038 — DRAFT, stay DRAFT.
- `agent-workspace/00-plan/10-architecture-v2.md` — superseded.
- `agent-workspace/00-plan/00-rova-v3-vision.md` — executive overview only; this NORTH-STAR is the source of truth.
- `PRINCIPLES.md` — pre-pivot content; §4 attribution rule still applies, the rest is historical.

## How a session picks this up

For any new Claude session in this repo:

1. Read this file end-to-end.
2. Read `CLAUDE.md` at repo root (orchestration rules).
3. Read `agent-workspace/00-plan/00-rova-v3-vision.md` only if you need executive depth — that is the v3 vision document, never the source of truth. This NORTH-STAR is the source of truth.
4. Spawn `rova-implementer` (substantive code/doc edits) or `rova-debugger` (diagnosing real bugs) from `.claude/agents/`. They re-anchor on this file automatically.
5. Before any operation under `.rova/runbooks/`, read the runbook AND grep `.rova/learnings.jsonl` for matching `task_kind`.
6. After every shipped slice, update §Phase tracker. One commit per update.

---

**Version:** 1.0
**Last updated:** 2026-05-01
