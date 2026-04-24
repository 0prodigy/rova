# Rova Platform — Architecture v2

**Status:** ADR-020 through ADR-030 ACCEPTED (2026-04-25). ADR-031 ACCEPTED (2026-04-25). Arch doc is now a **live reference**, not a skeleton. Final sign-off requires: deploy scripts green on a fresh laptop clone + one end-to-end capability-free reference goal visible in operator UI.

**Pivot thesis:** Rova is not a social-posting tool. Rova is a **generic goal-completion agent platform**. "Goalrunner" is the first product. Other products ship on the same control/data plane at `/<product>/...`.

---

## 0. Non-negotiable invariants

### 0a. Core-path invariant
Rova's **core path** must boot and complete a full user flow with:
- **One LLM API key** (provider-agnostic via gateway).
- **OSS self-hosted components only** (Postgres, Redis, Inngest OSS, Playwright, LiteLLM self-host, self-hosted Langfuse).
- **No paid vendor** on the required path.

Paid vendors (Modal, E2B, Browserbase, Unipile, hosted Langfuse, image/video SaaS) are **opt-in upgrades** behind capability flags. Anything on the required path that violates this is a review-blocker.

### 0b. Capability doctrine (ADR-031)
**Platforms are accelerators, not prerequisites.** The core goal loop completes with zero platform integrations connected. Three prereq classes in every run:

| Class | Blocks intake? | Meaning |
|-------|----------------|---------|
| `required` | yes | Outcome literally cannot be produced without this (resume file, target roles). |
| `accelerator` | no | Improves throughput/quality; surfaced as a "Connect X to speed this up" card, dismissable. |
| `informational` | no | Small context collected in intake chat (role, geography, budget). |

**Universal copy-content fallback:** every drafted message/post/application is emitted with a `copy_payload` alongside any automated-send mode. A user can complete a goal end-to-end by copy-confirm flow with zero platforms connected. Automated send is an accelerator.

**Loud failure:** when an automated path blocks (rate limit, auth expiry, anti-automation response), the agent surfaces the blocker loudly in the operator UI and falls through to copy-content mode. Silent degradation is a review-blocker.

### 0c. Feature-completeness rule (`PRINCIPLES.md §3`)
Every shipped feature is full-stack complete with real DB writes, real auth, real error handling, real E2E test, or it surfaces as "Coming soon" with zero backend code. No stubs in shipped paths.

### 0d. Deploy-per-phase
Every wave ships `scripts/build.sh` + `scripts/run-user-flow.sh` green on a fresh clone. A wave is not done without both (ADR-030).

---

## 1. Product shape

- Domain: `rova.<tld>`.
- Product routing: `/<product>/...` (Atlassian-style single-domain). v1 product: **Goalrunner**. Other products stubbed as "Coming soon".
- v1 flagship goals (PRD):
  - **F-07 "get me N interview calls"** — reference capability-free goal. Job-portal scrape + browser-apply + resume-tailoring + copy-content outreach. Completable with zero social platforms connected.
  - **F-08 "land brand collaborations via Instagram"** — copy-content-first; IG adapter is an accelerator added after P1.
- UI shell renders every PRD goal; unshipped goals show "Coming soon".

## 2. High-level system

```
┌────────────────────────┐     ┌────────────────────────────┐
│  Control plane         │     │  Data plane                │
│  Next.js + Supabase    │◄───►│  LangGraph runtime         │
│  Auth, billing, UI,    │     │  (FastAPI + Inngest step)  │
│  approval queue,       │     │                            │
│  operator dashboard    │     │  Per-tick DockerSandbox    │
└─────────┬──────────────┘     └──────────┬─────────────────┘
          │                               │
          └── Inngest durable workflow ───┘
                        │
          ┌─────────────┴──────────────┐
          │  Shared services (OSS)     │
          │  LiteLLM gateway (ADR-024) │
          │  Langfuse self-host        │
          │  Playwright worker         │
          │  Envoy egress-proxy        │
          │  MediaProvider registry    │
          └────────────────────────────┘
```

## 3. ADR status

| ADR | Topic | Status |
|-----|-------|--------|
| ADR-020 | Agent engine — **LangGraph 1.x + deepagents** | **ACCEPTED** |
| ADR-021 | Social platform stack + oneshot Zernio exit + capability sequencing | **ACCEPTED** |
| ADR-022 | Sandbox — DockerSandbox core + E2B/Modal opt-in + Envoy egress | **ACCEPTED** |
| ADR-023 | Browser — self-host Playwright + browser-use; Browserbase opt-in | **ACCEPTED** |
| ADR-024 | LLM gateway — LiteLLM self-host, role-routed, pre-flight USD cap | **ACCEPTED** |
| ADR-025 | Billing — v1 flat sub + daily USD cap; BYOK/PAYG v1.1 | **ACCEPTED** |
| ADR-026 | Memory — pgvector IVFFlat + Karpathy wiki; user vs shared split | **ACCEPTED** |
| ADR-027 | Skills — Anthropic SKILL.md + 4-status lifecycle + concordance promotion | **ACCEPTED** |
| ADR-028 | Observability — Langfuse self-host + OTel + 6-col `agent_runs` + Realtime | **ACCEPTED** |
| ADR-029 | Image/video — in-house `MediaProvider`; fal/Runway BYOK + ComfyUI local | **ACCEPTED** |
| ADR-030 | Deployment per phase + reusable build/run scripts | **ACCEPTED** |
| ADR-031 | Capability doctrine (accelerators vs requirements + copy-content fallback) | **ACCEPTED** |

## 4. Subsystems

### 4.1 Agent engine (ADR-020)
LangGraph 1.x Plan-and-Execute + deepagents sub-agents (pinned). Postgres checkpointer on Supabase. Four typed interrupts: `intake`, `prereq_fix`, `approval`, `replan_confirm`. Thin `Engine` protocol (`start/resume/pause/cancel/snapshot` → typed `EngineEvent`s) so OpenHands V1 can slot in as a tier-2 adapter for sandboxed code-exec sub-agents when its V1 SDK GA's. Anti-verbosity: thought ≤200 chars, typed action, typed outcome — written in same txn as side effect.

### 4.2 Goal lifecycle (ADR-020 + ADR-031)
`intake → prereq_fix (required only) → plan → (tick: act → observe → learn)* → replan_confirm → done`. `prereq_spec` is `{required[], accelerator[], informational[]}`. Only `required` blocks intake. Accelerators surface as dismissable suggestion cards on goal-start and re-offered mid-run when unblocking. Fixed-budget ticks; KPI-vector progress; discard-on-regression.

### 4.3 Social platform stack (ADR-021)
Oneshot Zernio removal in P0/P1. `SocialAdapter` protocol; every adapter MUST implement `preview() → CopyPayload` so copy-content fallback works even for disconnected users. Capability sequencing is goal-driven not platform-driven — P1 ships a capability-free reference goal first, platform tiles add as parallel independent waves.

### 4.4 Sandbox (ADR-022)
`DockerSandbox` core. Per-tick ephemeral container, no host FS, Envoy `egress-proxy` enforces per-run allow-list. Resource caps: 1 core / 1 GB / 120s / 512 MB tmpfs. `E2BSandbox` / `ModalSandbox` adapters opt-in per tier. Idempotency via `(run_id, tick, action_id)` dedup ledger in tool dispatcher.

### 4.5 Browser (ADR-023)
`playwright-worker` in compose; `browser-use` drives navigation via typed tool calls from the agent. Per-user encrypted cookie jars (`browser_sessions` table, RLS-scoped). `BrowserbaseClient` adapter opt-in. Browser actions pass through the sandbox egress allow-list.

### 4.6 LLM gateway (ADR-024)
LiteLLM self-host is the sole outbound LLM egress. Roles: `rova-plan` (Opus→GPT-4.1→Gemini 2.5 Pro), `rova-exec` (Sonnet→GPT-4.1-mini→Gemini Flash), `rova-classify` (Haiku→Gemini Flash). Headers `x-rova-run-id`, `x-rova-user-id`, `x-rova-role` required or 400. Redis Stream meter → `usage_events`. Pre-flight daily USD cap. Langfuse callback auto-attached.

### 4.7 Memory & knowledge (ADR-026)
- **User-private**: `user_memory_short` (per-run, auto-purged) + `user_memory_long` (IVFFlat, metadata pre-filter on `user_id`) + per-user Storage bucket with LLM-compacted Karpathy wiki.
- **Shared**: `shared_knowledge` + `shared_skills` tables + `shared-wiki` bucket. Promotion gate: ≥3 concordant artifacts from distinct users + PII scrub + moderator LLM + log. No user data hits shared un-scrubbed.

### 4.8 Skill registry (ADR-027)
Anthropic SKILL.md folder standard. `skills` table with `status ∈ {generated, reviewed, promoted, deprecated}` + `scope ∈ {user, shared}`. `auto_promote` flag on low-risk classes. openClaw SKILL.md resolution + tiered-Docker patterns copied (MIT, attributed). Planner cannot invoke non-promoted shared skills.

### 4.9 Approval queue & operator UI (ADR-028)
`agent_runs` extended: `current_node_id`, `current_thought`, `wait_reason`, `wait_ref`, `next_tick_at`, `goal_metric`. Page `/goalrunner/goals/[id]` streams observations via Supabase Realtime channel-per-run. Every approval card carries a `copy_payload` (ADR-031) with copy + "I sent it" confirm. Cost anomaly + retry-exhausted surface `operator_alerts`.

### 4.10 Billing (ADR-025)
v1: one flat paid tier + free tier + daily USD cap (pre-flight in gateway). Razorpay (INR, live) + Stripe (USD, geo-routed). Core boots without any billing configured. v1.1 adds BYOK + PAYG + margin. v1.2 adds compute tiers UI.

### 4.11 Image / video (ADR-029)
In-house `MediaProvider` interface (no OSS drop-in layer covers our required set). v1 adapters:
- **Image BYOK:** `FalAdapter` (default), `BFLAdapter`, `OpenAIImagesAdapter` via LiteLLM.
- **Image local:** `ComfyUIAdapter` with FLUX.1-schnell default (Apache-2.0, commercial-safe); FLUX.1-dev/Krea opt-in with non-commercial license badge.
- **Video BYOK:** `RunwayAdapter` (default), `LumaAdapter`, `FalVideoAdapter`.
- **Video local:** `ComfyUIVideoAdapter` with Wan 2.1 1.3B default; HunyuanVideo 1.5 quality tier.
- GPU adapters live in `docker-compose.optional.yml` — core compose has no media provider. Disconnected media surfaces "Add a key or run locally" per feature-completeness rule.

### 4.12 Deployment (ADR-030)
Per wave: `scripts/build.sh` + `scripts/run-user-flow.sh` + `docker-compose.yml` (core-OSS only) + `DEPLOY.md` + CI gate. Opt-in paid services layer in via `docker-compose.optional.yml`. Phase targets:

| Phase | Scope |
|-------|-------|
| P0 | Skeleton: Next.js + FastAPI + Postgres + Redis + Inngest + LiteLLM + Langfuse + Playwright. `scripts/run-user-flow.sh` green on fresh clone. |
| P1 | Capability-free reference goal end-to-end ("get me N interview calls"): job-portal scrape + browser-apply + resume-tailoring + copy-content outreach + KPI tracking. |
| P2 | Second goal (F-08 copy-content-first) + skill registry v1 + operator UI. |
| P3 | Memory & learning (user + shared), wiki compaction. |
| P4 | Billing live (Razorpay) + daily USD cap. |
| P5 | Platform adapter tiles in parallel (Bluesky, Meta Graph, LinkedIn via browser-use, Twitter). Each independent. |
| P6 | BYOK + PAYG + margin. Compute tiers UI. |

## 5. Reference sequence: F-07 "10 interview calls" (capability-free path)

1. User submits goal prompt in `/goalrunner/new`.
2. Planner LLM generates `prereq_spec`:
   - `required = {resume_file, target_roles[], geography, weekly_send_budget}`
   - `accelerator = {linkedin_connected, meta_ad_account, email_for_outreach, google_search_console}`
   - `informational = {career_story, salary_band}`
3. Intake interrupt blocks on `required` only. Chat collects `informational`. Accelerators rendered as dismissable cards: "Connect LinkedIn to auto-send connection requests — or we'll draft them for you to copy."
4. Plan node drafts DAG: discover-portals → scrape-matching-jobs → dedupe → per-job: tailor-resume → draft-application → approval → (auto-submit via browser if Apply flow available) OR (copy-content with portal URL) → track-response → learn.
5. Per tick: LangGraph node runs in `DockerSandbox`, emits thought/action/outcome in same txn as side effect. LLM calls go through LiteLLM with role + daily cap.
6. Approval queue card for each application carries `copy_payload` (resume + cover letter + portal URL). Automated submission only fires if (a) browser adapter succeeds and (b) user's approval mode permits.
7. Failure modes: portal anti-automation → loud alert + fall through to copy mode; resume tailoring fails safety check → pause with `wait_reason=approval`.
8. KPI vector `{interview_calls, applications_sent, response_rate, interview_rate}`. Completion = `interview_calls ≥ target` OR user cancels.
9. Weekly report + learning pass: edit-diffs on resumes/cover-letters become `correction` memories; successful portal scrapers propose `skill` promotions (gated).

## 6. Explicitly out of scope for v1

- Multi-tenancy / teams.
- Public skill marketplace UI.
- Compute-tier selection UI (architecture supports; deferred to v1.2).
- BYOK UI (v1.1).
- PAYG billing + margin configuration UI (v1.1).
- PRD goals beyond F-07 and F-08.
- Threads / TikTok / YouTube / Pinterest adapters.

## 7. Living conventions

- Every implementer ticket lists: required + accelerator prereqs; which adapters it touches; copy-content mode wiring; E2E script extension; Langfuse trace propagation.
- Every new table has RLS + policy unless explicitly documented as service-role-only.
- Every outbound tool call is idempotent by `(run_id, tick, action_id)`.
- Every LLM call has `x-rova-role` and goes through LiteLLM.
- Every agent action writes `agent_observations` + updates `agent_runs` wait columns in the same transaction as the side effect.

---

**Remaining to final-sign:** P0 scripts green on a fresh laptop clone + one capability-free reference goal visible in operator UI end-to-end.
