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

- **Status:** done
- **Entry criteria:** Phase 0 exit criteria all checked.
- **Exit criteria:**
  - [x] PoC #1 refactored into `system/` (engine) + `products/seo-auditor/`.
  - [x] `products/<slug>/` layout proves itself (SKILL.md frontmatter, typed helpers, ext schema lifecycle).
  - [x] PoC #2 (CareerOps) half-built; gaps in the engine surfaced and patched.
  - [x] Shared memory `agent_observations` writes live and exercised by both products.
  - [x] `agent_memory_long` pgvector retrieval live (Slice 1d follow-up — Gemini key rotated, embedding model swapped to `gemini-embedding-001` at 768-dim, re-embed cron drained the 3-row backlog, and `scripts/cross-product-retrieval-smoke.py` confirms HNSW cosine retrieval returns rows from both products under `cross_product=True` against cloud Supabase. Run output in `agent-workspace/02-outputs/cross-product-retrieval-2026-05-02.md`).
  - [x] LLM-judge benchmarking harness wired.
- **Last update:** 2026-05-02 — Phase 1 closed; entering Phase 2. Slice 1d follow-up — Gemini key rotated; embedding model swapped from retired `text-embedding-004` to `gemini-embedding-001` at 768-dim (commit `phase-1-slice-1d-followup: switch embedding model to gemini-embedding-001 (768-dim)`); re-embed cron drained the 3-row backlog (2 career-ops + 1 seo-auditor) on first invocation against the live provider; cross-product retrieval verified end-to-end via `scripts/cross-product-retrieval-smoke.py` — both products' rows surface under `cross_product=True`, same-product filter still scopes correctly. One latent bug found+fixed in `rova_agent.memory.store.search_long` (asyncpg-UUID double-wrap) — pytest 297/297. The retrieval exit-criterion box now ticks; remaining open items are out-of-scope for Phase 1 (180-day prune cron, Inngest scheduled-trigger wiring). Original Slice 1d entry: loop-tightener after Slice 1c benchmark hit 0 PDFs and 0 ATS≥80. Four commits: (1) `system/blobs.BLOB_BUCKET` flipped from `rova-products` (didn't exist on cloud) to `resumes` (already exists, private); per-product path prefix still isolates products inside the bucket. (2) Greenhouse boards re-curated — dropped `polyai` (sales-heavy) + `openai` (404 on public boards-api), added stripe/databricks/cloudflare/vercel/airbnb/gitlab; new manifest keys `title_include` / `title_exclude` applied as a pre-keyword gate; round-robin merge across boards so a single board can't crowd out smaller boards at small limits. (3) Re-embed cron scaffolded — `system/jobs/reembed_memory.py` + `scripts/reembed-memory.py` + `.rova/runbooks/reembed-memory.md`. CLI + runbook (NOT Inngest) because the existing `inngest_handlers/` layer only carries event-triggered handlers; the inner `reembed_batch(...)` stays identical when scheduled-trigger Inngest is wired later. Smoke verified end-to-end with monkeypatched embed; NOT executed against the real (broken) Gemini key. (4) Benchmark v2 re-run with `--render-pdf` ON: 11 jobs / 11 matches / **5 tailored PDFs uploaded to Supabase Storage and signed-URL spot-checked HTTP 200 (was 0 in 1c)** / 5 ATS-scored / 0 LiteLLM 4xx/5xx / 1 observation + 1 learning written. ATS≥80 still 0 — diagnosed as test-resume-vs-board-seniority mismatch (the test resume is a junior intern + MERN dev; the new boards are Anthropic/Stripe/Databricks/etc which only post senior roles), NOT a token-tuning issue. Per stuck-loop guard, surfaced instead of running a 2nd token tune. Full v2 results in `agent-workspace/02-outputs/career-ops-benchmark-2026-05-02-v2.md`. pytest 297/297, `npm run build` green. No Phase 1 box state changed in this slice — engine work landed cleanly; the un-ticked retrieval box stays un-ticked (Gemini key still invalid).

### Phase 2 — Frontend

- **Status:** done
- **Entry criteria:** Phase 1 exit criteria all checked.
- **Exit criteria:**
  - [x] Real chat intake flow.
  - [x] Dynamic JSON-Schema forms (Primitive A) rendering against live HITL requests.
  - [x] One product dashboard live.
  - [x] Multi-tenant auth + per-user RLS (covers all agent_*, ext_*, ui_*, chat_*, billing tables; verified via two-user RLS leak test in Slice 2b).
  - [x] Pre-pivot routes fully retired.
- **Last update:** 2026-05-02 — Slice 2g-billing — Razorpay test-mode integration, /settings page, plan enforcement gate, login de-pivoted. Phase 2 closed.

### Phase 3 — Landing + first sale

- **Status:** in progress (Slices 3-1 foundation + 3-2a landing + 3-2b SEO surface + 3-2c CareerOps surface shipped)
- **Entry criteria:** Phase 2 exit criteria all checked.
- **Exit criteria:**
  - [x] Marketing page + pricing live.
  - [ ] Payment (Razorpay or Stripe — both already in v2) wired end-to-end.
  - [ ] Basic analytics (PostHog or equivalent) live.
  - [ ] At least one product sold to a paying user.
- **Last update:** 2026-05-02 — Phase 3 launch sprint, three parallel worktrees on top of foundation. Slice 3-1 foundation: shared ui-primitives (Sparkline/MetricGrid/DataTable/Drawer/Diff/Badge/Sidebar/ProductSwitcher/CommandBar/RunTimeline/HitlGate/TokenMeter), dark-token sweep across app/src/app/** + ui-surface/**, four-region shell on /(authed)/g/[goal_id] (Sidebar + ChatRail + UiSurface + AgentContextRail with cmd-K mounted). Slice 3-2a landing (Worktree A): /(marketing)/* route group — NavBar, Hero (faux dashboard preview), Features (6 tiles), Products (SEO+CareerOps with sparklines), HowItWorks, PricingTeaser (3 plan cards, INR), FAQ (native details accordion), Footer; /pricing dedicated page with full feature-comparison table; /page.tsx anon→landing, authed-mint preserved; Subscribe wired to /api/razorpay/checkout (plan_slug contract: free/pro_monthly/pro_annual). Slice 3-2b SEO surface (Worktree B): dense Linear×Bloomberg dashboard on /audits + /audits/[id] — KPIRibbon (4 tiles + sparklines), AuditTable + severity chips, ActiveCrawlsPanel, RunNowBar, CrawlDiffBanner, ThematicGrid (4×2 categories), IssueTable + IssueDrawer (Why/How tabs); audits-db.ts +getAuditWithFindings/getPreviousAuditForDomain/aggregateAuditKpis/computeHealthScore; seo-auditor-starter.ts → 4-KPI ribbon + live Status pulse. Slice 3-2c CareerOps surface (Worktree C): /career-ops fully rebuilt as RSC dashboard — RunNewJobBar (collapsed form), KPIRibbon (5 tiles), PipelineTable, JobDrawer (3 tabs: Resume w/ side-by-side Diff, ATS w/ 15-check checklist + keyword-gap copy, Notes w/ localStorage); career-ops-db.ts (listCareerOpsRuns/listMatchesForRun/aggregateCareerOpsKpis, RLS-respecting via ext_career_ops schema, graceful empty); career-ops-starter.ts mirrors seo-auditor-starter shape. Build green, lint clean. Deferred (P1): originalResumeText (needs resume_parse.full_text), pipeline_status DB column, Notes DB persistence, /api/career-ops/download endpoint, cover letter generator, real KPI sparkline trends, multi-run selector, ATS per-check rationale parsing. Other deferrals: products/seo_auditor/ui_starter.json JSON re-sync; Re-crawl/Schedule/Share button backends; ?next= login redirect honor.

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
