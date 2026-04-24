# Rova Platform — Architecture v2 (pivot skeleton)

**Status:** DRAFT SKELETON. Every `TBD → see ADR-NNN` below is an open decision. Do not treat this doc as locked until all referenced ADRs are signed. Re-sign this doc when the last ADR lands.

**Pivot thesis:** Rova is no longer a social-posting tool. Rova is a **generic goal-completion agent platform**. "Goalrunner" is the first product (social-media goals). Other products ship on the same control/data plane at `/<product>/...`.

---

## 0. Core-path invariant (non-negotiable)

The Rova **core path** must boot and complete a full user flow with:
- **One LLM API key** (provider-agnostic via gateway).
- **OSS self-hosted components only** (Postgres, Redis, Inngest OSS, Playwright, LiteLLM self-host, self-hosted Langfuse or Langfuse-compatible OSS trace store).
- **No paid vendor** on the required path.

Paid vendors (Modal, E2B, Browserbase, Unipile, Postiz-cloud, hosted Langfuse, Zernio, image/video SaaS) are **opt-in upgrades** behind capability flags. A fresh-clone + `scripts/build.sh` + `scripts/run-user-flow.sh` must work with only an LLM key.

Everything below respects this invariant. Any component that violates it is flagged "OPTIONAL".

---

## 1. Product shape

- Domain: `rova.<tld>`.
- Product routing: `/<product>/...` (e.g. `/goalrunner/goals/:id`). Atlassian-style single-domain.
- v1 product: **Goalrunner** (social-media goal completion). Other products stubbed as "Coming soon".

## 2. High-level system

```
┌────────────────────────┐     ┌────────────────────────────┐
│  Control plane         │     │  Data plane                │
│  (Next.js + Supabase)  │<────│  (Agent runtime + sandbox) │
│                        │     │                            │
│  Auth, billing, UI,    │     │  Per-tick engine execution │
│  approval queue,       │     │  Tool calls, browser,      │
│  operator dashboard,   │     │  skill execution           │
│  goal state            │     │                            │
└────────────────────────┘     └────────────────────────────┘
         │                                │
         └── Inngest durable workflow ────┘
                     │
           ┌─────────┴──────────┐
           │  Shared services   │
           │  LLM gateway       │  TBD → see ADR-024
           │  Observability     │  TBD → see ADR-028
           │  Skill registry    │  TBD → see ADR-027
           │  Memory/knowledge  │  TBD → see ADR-026
           │  Billing/usage     │  TBD → see ADR-025
           └────────────────────┘
```

## 3. Open decisions (must be signed before implementation)

| ADR | Topic | Status |
|-----|-------|--------|
| ADR-020 | Agent engine (OpenHands / Claude Agent SDK / LangGraph-PE+deepagents / hybrid) | stub |
| ADR-021 | Social platform stack + Zernio exit sequencing | stub |
| ADR-022 | Sandbox & execution environment (Docker local / E2B / Modal / tier-choice) | stub |
| ADR-023 | Browser automation (Playwright self-host / Browserbase) | stub |
| ADR-024 | LLM gateway + BYOK + model routing (LiteLLM self-host) | stub |
| ADR-025 | Billing model (subscription-only v1 / PAYG v1.1 / BYOK v1.1) | stub |
| ADR-026 | Memory + knowledge store (pgvector + LLM Wiki markdown) | stub |
| ADR-027 | Skill registry + promotion pipeline (Anthropic SKILL.md + openClaw patterns) | stub |
| ADR-028 | Observability (OSS Langfuse-compatible + OTel + Supabase Realtime) | stub |
| ADR-029 | Image / video generation (third-party-API-key + local-run adapter) | stub |
| ADR-030 | Deployment per phase + reusable build/run scripts | stub |

## 4. Subsystems (one-paragraph each, detail in ADR)

### 4.1 Agent engine
LangGraph Plan-and-Execute with deepagents-style sub-agents, adapter-wrapping OpenHands where OpenHands' Action/Observation loop fits (research + browser tool use). Claude Agent SDK is a tier-2 adapter. Exposes an `Engine` protocol (`start/resume/pause/cancel/snapshot`) producing typed `EngineEvent`s; approval parking + same-transaction `agent_observations` writes are infra-level, not engine-level. **TBD → see ADR-020.**

### 4.2 Goal lifecycle
Intake interrupt (LLM generates `prereq_spec` stored on `agent_runs.prereq_spec`) → prereq-fix interrupt (deterministic checker judges each tick) → plan → fixed-budget tick loop → approval interrupt → act → learn → replan-confirm interrupt. KPI-vector goal-progress (not step-count) determines completion. Karpathy autoresearch: single-scalar outcome per tick; discard-on-regression. **TBD → see ADR-020, ADR-026.**

### 4.3 Social platform stack
Adapter-per-capability (`SocialAdapter` Protocol in Python). Zernio is **quarantined** behind one adapter implementation and removed after LinkedIn-via-alternative and Instagram-via-alternative prove end-to-end. Default OSS adapters: AT Protocol (Bluesky), Meta Graph direct, Postiz self-host for feed-management, browser-use + self-hosted Playwright for cold-DM flows. Unipile is an OPTIONAL paid LinkedIn upgrade. **TBD → see ADR-021, ADR-023.**

### 4.4 Sandbox
Core path: local Docker sandbox per tick (OSS). OPTIONAL upgrades: E2B (shared queue), Modal Functions (dedicated per user/agent). Tier-choice UI but core works without any paid tier. Sandbox surface: no host FS mount, allow-listed egress only, per-tick resource caps, idempotent boundaries. **TBD → see ADR-022.**

### 4.5 LLM gateway
LiteLLM self-hosted. BYOK pass-through (user key) OR platform-key-with-margin. Redis-Stream meters each call → `usage_events`. Upstash-ratelimit OSS for per-user caps. Multi-model routing: Opus planning, Sonnet execution, Haiku classify, content-gen with provider fallback. Daily USD cap enforced **before** LLM call. **TBD → see ADR-024, ADR-025.**

### 4.6 Memory & knowledge
Two layers:
- **User-private**: `user_memory_*` tables + user-owned markdown files in Supabase Storage. Strict RLS, GDPR-deletable.
- **Shared (cross-user learning)**: `shared_skills` + `shared_knowledge` pgvector tables (IVFFlat + metadata pre-filter). Promotion gate: ≥3 concordant artifacts + PII scrub + moderator-LLM approval.
Karpathy LLM Wiki pattern (compounding LLM-maintained markdown) over raw RAG. **TBD → see ADR-026.**

### 4.7 Skill registry
Anthropic SKILL.md folder standard. 4-status lifecycle: `generated → reviewed → promoted → deprecated`. Per-skill-class `auto_promote` flag. openClaw Gateway + ClawHub patterns studied; we copy SKILL.md resolution + tiered-sandbox pattern, we do not depend on openClaw as a service. **TBD → see ADR-027.**

### 4.8 Approval queue & operator UI
`approval_queue` + Supabase Realtime channel-per-run. Per-goal Operator page at `/goalrunner/goals/[id]` shows current node, current thought, wait-reason, next-tick-at, KPI-vector progress. Extends `agent_runs` with 6 new columns (see observability research). **TBD → see ADR-028.**

### 4.9 Billing
v1: Single flat subscription + platform-key-only + daily USD cap. v1.1: PAYG + BYOK + margin on platform-key usage. v1.2: 3-tier compute (shared / dedicated-user / dedicated-agent). Razorpay (INR, live) + Stripe (USD, geo-routed, env-gated). **TBD → see ADR-025.**

### 4.10 Image / video generation
Provider-agnostic interface with two adapter families:
- **Third-party API-key** adapters (fal.ai, Replicate, OpenAI Images, Runway, etc.) — user supplies key, we charge margin only if using platform key.
- **Local-run** adapters (ComfyUI for image, FFmpeg + Stable-Video-Diffusion for video). Core path runs local-only. **TBD → see ADR-029.**

### 4.11 Deployment per phase
Every wave ships with `scripts/build.sh` (builds deployable image) + `scripts/run-user-flow.sh` (end-to-end happy path against local stack). Core `docker-compose.yml` runs the full OSS stack on a developer laptop. Production target per phase is recorded in the wave plan. **TBD → see ADR-030.**

## 5. Sequence: Goalrunner F-07 "10 interview calls" (illustrative)

1. User submits goal prompt.
2. Planner LLM generates `prereq_spec`: LinkedIn-connected, resume uploaded, target roles, geography, weekly-send budget.
3. Intake interrupt fires until prereqs satisfied (deterministic checker, not LLM).
4. Plan node drafts DAG: scrape-jobs → dedupe-targets → draft-connection-request → approval → send → track-response → learn.
5. Sub-agents run in sandbox per tick. Each tick: thought (≤200 chars) + typed action + typed outcome, written to `agent_observations` in same txn as action.
6. Approval queue surfaces each outbound message. User edits → edit-diff becomes a `correction` memory.
7. KPI vector: `{interview_calls: 0→10, response_rate, connection_rate}`. Completion = metric hits target OR user cancels.
8. Weekly report + learning pass updates `user_memory_long` and proposes skill promotions.

## 6. What is explicitly out of scope for v1

- Multi-tenancy / teams.
- Marketplace for user-authored skills (SKILL.md format supports it; UI deferred).
- 3-tier compute UI (architecture supports it; v1 ships shared queue only).
- BYOK (v1.1).
- PAYG billing (v1.1).
- All PRD goals except F-07 (LinkedIn interviews) and F-08 (Instagram collabs).

---

**Signatures required before lock:** ADRs 020–030 signed; deploy scripts green on a fresh laptop clone; one end-to-end goal run visible in operator UI.
