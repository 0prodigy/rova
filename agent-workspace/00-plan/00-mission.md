# Rova — Mission Brief (locked decisions)

This document is the single source of truth for downstream agents. If something is not written here, check `04-decisions/` or ask before inventing.

## Product

- **Name:** Rova (rebrand from SocialClaw). Domain `zernio.com` is incidental — Zernio is a **third-party social-connection partner**, not our product.
- **North-star PRD:** `agent-workspace/03-context/rova-handoff-readme.md` and the v2 PRD (copy at `tmp/sai-handoff/social-ai-agent/project/uploads/second-prd.md`). Treat the PRD as vision; scope below is what we actually build now.
- **Design handoff:** `agent-workspace/03-context/rova-designs/` — HTML/CSS/JSX prototypes. Recreate visually, do not copy internal structure.

## Hard rules from the user (non-negotiable)

1. **No stubs, no scaffolding.** Every backend feature we ship is complete. The UI may show "Coming soon" or disabled states for features we haven't built — but nothing we mark done is half-wired.
2. **Python for the agent runtime.** Framework choice is ours to make (see §Decisions).
3. **Adapter pattern** for social platforms. Start with one. Do not try to wire 13 at once.
4. **Freemium-first vendor picks.** Every vendor we add must have a free tier sufficient to carry 1k–10k users. Prefer vendors we already have (Supabase).
5. **One agent goal must actually work end-to-end** in v1: "Get interview calls via LinkedIn" (PRD F-07).
6. **A second goal** gets implemented to prove the framework generalises. We pick: **"Land brand collaborations via Instagram DM"** (PRD F-08). Rationale: most orthogonal to F-07 (different platform, different outreach style, different targeting), which will surface adapter-pattern gaps fastest.
7. **Communication protocol with sub-agents:** files in `agent-workspace/`. Briefs in `01-briefs/`. Each agent writes outputs/progress to `02-outputs/<agent-id>/`. Do not dump long context into prompts — reference files.
8. **Model tiering:** Opus 4.7/4.6 high-thinking for planning. Sonnet for implementation. Haiku for small research/exploration.

## Locked technical decisions

These are locked unless the planner produces a written argument in `04-decisions/` for changing them.

| Layer | Choice | Why | Free tier |
|---|---|---|---|
| Frontend | Keep Next.js 16.2 / React 19 (existing) | User didn't ask to replace it | n/a |
| Agent runtime | **Python (FastAPI)** | User decision | n/a |
| Agent framework | **Planner decides between LangGraph vs Agno** (write `04-decisions/001-agent-framework.md`) | Both fit; decision needs short research spike | both free/OSS |
| Agent orchestration / durable workflows | **Inngest** | Event-driven durable functions, handles long-running goal loops, retries, cron | 50k steps/mo free |
| Python host | **Modal.com** primary, Fly.io fallback | AI-workload optimised; Modal has $30/mo free credit | yes |
| LLM primary | **Google Gemini 2.0 Flash** (already integrated) | Already wired; generous free tier | yes |
| LLM routing | **OpenRouter** for model flexibility | One key, all models | pay-as-you-go |
| LLM observability | **Langfuse** (Braintrust-alternative, OSS, self-host or cloud) | User asked "Braintrust-like"; Langfuse is the freemium OSS equivalent | 50k obs/mo cloud, unlimited self-host |
| App/infra tracing | **OpenTelemetry SDK** → **Grafana Cloud free tier** (or SigNoz self-host) | Industry standard | 10k series / 50GB logs free |
| Agent memory | **Supabase pgvector** + structured tables (`agent_memory_*`) | Already have Supabase | yes |
| Vector embeddings | **Gemini embedding-001** or **BGE via fal.ai** | Free / generous | yes |
| DB / Auth | **Supabase** (existing) | existing | yes |
| Social API | **Zernio** (`zernio.com/api/v1`) — partner | existing | BYO key per user |
| Billing | **Razorpay** (INR) + **Stripe** (USD, geo-routed). Razorpay test key `REDACTED_RAZORPAY_KEY_ID` / secret `REDACTED_RAZORPAY_KEY_SECRET` provided. Stripe keys pending. | user decision | yes |
| Trend/web data | **Tavily** (search) + **Firecrawl** (scrape) | freemium | yes |
| Image gen (later) | **fal.ai** (Flux free credits) | freemium | yes |
| Video/avatar (later) | Out of scope v1 — UI shows "Coming soon" | — | — |

## v1 scope (what must actually ship & work)

### In scope — backend must be feature-complete

1. **Auth & subscription** — Supabase auth, Razorpay active, Stripe code written (env-gated), geo-routed pricing page (INR + USD).
2. **Zernio-based account connection** — adapter pattern, LinkedIn adapter fully implemented first, Instagram adapter second. Other 11 platforms: UI tiles present, disabled with "Coming soon".
3. **Agent runtime** — Python FastAPI service, chosen framework, deployed to Modal.
4. **Agent goal loop: "Get interview calls via LinkedIn"** (F-07) — all sub-steps: recruiter discovery → outreach strategy → connection request drafts → DM sequence drafts → approval queue → sending via Zernio LinkedIn adapter → outcome tracking → weekly report → learning.
5. **Agent goal loop: "Land brand collaborations via Instagram"** (F-08) — DM outreach flow, pre-outreach warm-up engagement, tracking. Proves adapter pattern.
6. **Approval queue** (F-11) — all modes: full-approval, auto-post, full-auto, per-action-type override.
7. **Agent observation log** (F-10) — thought/action/outcome triples, searchable.
8. **Memory & learning** (F-18) — persistent corrections, edit-diff learning, outcome feedback into prompts/policy next session.
9. **Token & cost tracking** — every LLM call + every platform action logged to `usage_events`. Per-user roll-up. Tier limits enforced.
10. **LLM observability** — Langfuse traces on every agent run.
11. **App observability** — OTel traces from Next.js → FastAPI → DB.
12. **Prompt library** — versioned, in-repo, with prerequisites/checklist per goal type (see §Prompting doctrine).

### Out of scope v1 — UI present, backend deferred

- F-04 (image gen), F-05 (video gen), F-06 (avatars). Settings page shows config, generate buttons disabled with tooltip.
- F-15 (trend engine) — trend feed shows placeholder state. Basic Tavily-backed search wired only for outreach context-gathering.
- LinkedIn/IG DM *sending* is bound by what Zernio's API actually exposes. If Zernio doesn't support LinkedIn connection-request API, drafts stop at "ready to send — click to open in LinkedIn" mode. Research agent must verify this before implementers build.
- Goals #3–#6 from the PRD. UI shows them, selecting any goal other than the two supported shows "Joining the waitlist" modal.

## Prompting doctrine (must apply to every agent)

1. **System prompt per goal type** lives in `rova-agent/prompts/goals/<goal_slug>.md`, versioned.
2. **Prerequisite checklist** — before the agent takes any action, it verifies: account connected, brand/identity configured, audience profile warmed up, rate-limit budget available, previous action outcomes ingested. A prerequisite failure pauses the loop and surfaces a UI card.
3. **Thought/Action/Outcome** structured output for every step (matches F-10). Parsed into `agent_observations` table.
4. **Learning hook** — at end of every run and after every outcome delta, the agent writes a memory update to `agent_memory_*`. New sessions rehydrate relevant memory via vector similarity + structured retrieval.
5. **Guardrails** — toxicity + brand-safety classifier runs before any generated asset enters the approval queue (Gemini's safety settings + custom classifier chain).

## Repo layout target (after refactor)

```
social-agent/
  app/                         # existing Next.js — refactor to Rova branding, keep TS
  rova-agent/                  # NEW Python FastAPI service
    pyproject.toml
    src/rova_agent/
      adapters/                # platform adapters (linkedin, instagram, ...)
      agents/                  # agent definitions per goal
      prompts/                 # versioned prompts
      memory/                  # pgvector + structured memory
      tools/                   # agent tools (search, scrape, zernio, supabase)
      observability/           # langfuse + otel wiring
      workflows/               # inngest durable functions
  inngest/                     # optional shared inngest config
  infra/                       # modal, supabase migrations, grafana dashboards
  agent-workspace/             # this dir — planner/implementer files
```

## Ready-to-execute prerequisites for implementers

Before any implementer writes code:
- Planner produces `00-plan/10-architecture.md` (full system diagram + sequence diagrams for the two goals).
- Planner produces one brief per implementer in `01-briefs/`.
- Haiku research agent produces `05-research/zernio-linkedin-capabilities.md` — what LinkedIn actions Zernio's API actually supports today. No brief depends on un-researched platform capabilities.
- Haiku research agent produces `05-research/agent-framework-2026.md` — LangGraph vs Agno current state (Apr 2026).
- Planner writes `04-decisions/001-agent-framework.md` citing that research.

---
*Last updated: 2026-04-18 by orchestrator (Claude).*
