# Wave Plan — Implementer Fan-Out

Status: LOCKED for kickoff. Each wave finishes before the next begins. Within a wave, briefs run in parallel unless a dependency is listed.

Model assignment: Sonnet for all implementation briefs; Haiku only for the research punts below.

## Wave 1 — Foundations

Goal: database + Python service skeleton + frontend rebrand. No agent logic yet.

| Brief | File | Blocks | Prereqs |
|-------|------|--------|---------|
| Supabase schema | `01-briefs/10-supabase-schema.md` | — | — |
| Rebrand + new routes scaffold | `01-briefs/11-rebrand-frontend.md` | — | — |
| Pricing geo (new tier matrix, no free plan) | `01-briefs/12-pricing-geo.md` | — | — |
| 14-platform accounts grid | `01-briefs/13-accounts-14-platforms.md` | — | — |
| Python service foundation (FastAPI + Modal + OTel + Langfuse + Agno + Inngest) | `01-briefs/20-python-service-foundation.md` | — | **must read** `05-research/agno-production-patterns-2026.md` |
| Inngest workflows (primary durability backbone) | `01-briefs/27-inngest-workflows.md` | — | agno-production-patterns research |
| Billing Razorpay + Stripe (env-gated, new tiers, trial) | `01-briefs/30-billing-razorpay-stripe.md` | — | — |

Wave 1 DoD: migrations land (including `014_agno_storage.sql` and `015_subscription_tier_redesign.sql`); rova-agent deploys to Modal with `/health` green, OTel + Langfuse emitting heartbeat; Next.js pricing page renders both currencies with three tiers + trial CTA; Razorpay test charge E2E green.

## Wave 2 — Adapters, Tools, Prompts, Memory, Guardrails

| Brief | File | Depends on |
|-------|------|-----------|
| Platform adapter layer (provider registry, LinkedIn + IG) | `01-briefs/21-platform-adapter-layer.md` | 20 |
| Agent tools (Agno `@tool`) | `01-briefs/22-agent-tools.md` | 21 |
| Agent prompts library (Agno description + instructions) | `01-briefs/23-agent-prompts.md` | 20 |
| Memory + learning (Agno memory + pgvector) | `01-briefs/26-memory-learning.md` | 10, 20 |
| Guardrails + safety | `01-briefs/28-guardrails-safety.md` | 20 |

Wave 2 DoD: every tool has a passing unit test; each (platform, capability) pair routes to correct provider and is tested; guardrail chain returns structured verdicts; memory round-trip (write → vector search → read) verified through both our pgvector tools and the Agno memory adapter.

## Wave 3 — Agent Teams + UI

| Brief | File | Depends on |
|-------|------|-----------|
| Agno Team F-07 | `01-briefs/24-agent-f07.md` | 22, 23, 26, 27, 28 |
| Agno Team F-08 | `01-briefs/25-agent-f08.md` | 22, 23, 26, 27, 28 |
| Observability UI | `01-briefs/31-observability-ui.md` | 10, 20 |
| Approval queue UI | `01-briefs/32-approval-queue-ui.md` | 10, 11 |
| Goal setup wizard | `01-briefs/33-goal-setup-wizard.md` | 11, 13 |

Wave 3 DoD: F-07 tick runs end-to-end (discovery → drafts → approval queue → simulated send → outcome ingest → memory write) with Agno session rehydrated across Inngest step boundaries. F-08 same. UI shows live observations.

## Wave 4 — E2E tests + launch polish

| Brief | File | Depends on |
|-------|------|-----------|
| E2E tests | `01-briefs/40-e2e-tests.md` | all prior |

## Research punts (Haiku)

- `05-research/agno-production-patterns-2026.md` — **ALREADY WRITTEN** (lead architect). Blocks briefs 20, 22, 24, 25, 26.
- `05-research/modal-fastapi-deploy.md` — blocks brief 20.
- `05-research/inngest-python-patterns-2026.md` — blocks brief 27.
- `05-research/stripe-geo-webhook-next16.md` — blocks brief 30.
- `05-research/guardrail-toxicity-model-2026.md` — blocks brief 28.
- `05-research/linkedin-public-scraper-feasibility-2026.md` — NEW, blocks brief 21 (ADR-006 requires LinkedIn analytics via scraper; confirm Firecrawl-based feasibility + ToS posture).

## Parallelism rules

- Implementers never share files; each brief lists files it owns.
- Shared types (Python `state.py`, TS `lib/pricing.ts`) created by Wave 1 briefs and frozen before Wave 2.
- Out-of-scope issues raised in `02-outputs/<id>/log.md`; orchestrator decides defer vs patch.

## Launch bar

- All briefs DoD passed.
- One E2E per feature green.
- Manual smoke of F-07 on a real LinkedIn test account producing ≥1 queued deeplink + ≥1 queued comment draft.
- Razorpay live payment + 7-day trial flow complete end-to-end.
- Grafana + Langfuse green.
