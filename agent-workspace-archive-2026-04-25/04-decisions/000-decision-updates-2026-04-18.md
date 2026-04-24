# Decision Updates — 2026-04-18 (binding, overrides earlier docs)

User resolved the 5 sanity-check questions and issued one additional override. All earlier docs are superseded by this file where they conflict.

## 1. Cold LinkedIn first-touch — CONFIRMED
Draft + "Send in LinkedIn" deeplink for cold connection requests and cold InMail. Agent-automated end-to-end for everything after the connection is accepted. Marketing copy never claims "fully automated cold outreach."

## 2. Zernio scope — DOWNGRADED
- Keep Zernio (per-user API key) **for account connection + posting** only. This is the cheap, reliable part of Zernio.
- Do NOT use Zernio's paid engagement / insights APIs. We build those ourselves (or use OSS equivalents) per platform.
- **Adapter layer must be provider-pluggable per platform.** LinkedIn-posts may go through Zernio while LinkedIn-analytics goes through a custom scraper; Instagram-posts may go through Zernio while Instagram-insights uses Meta Graph API directly or an OSS scraper.
- Adapter base class must expose capability flags per (platform, concern): `{posts, comments, dms, follow, analytics, search}`. Each capability is satisfied by exactly one provider at runtime, chosen from a registry, with fallback.
- Before adding any adapter that uses a paid Zernio endpoint: stop, write an ADR, confirm cost. Default answer is "find OSS or build it."
- If any platform's critical capability cannot be served by a free source, escalate — not a silent Zernio paid fallback.

## 3. Pricing — REDESIGNED
- **No free plan.** Remove the Free tier entirely.
- Three paid tiers, all positioned for healthy margin:
  | Tier | USD / month | INR / month | Accounts | AI generations | Active goals | Agent actions / day |
  |---|---|---|---|---|---|---|
  | **Launch** | $19 | ₹1,599 | 2 | 100 | 1 | 50 |
  | **Growth** | $39 | ₹3,299 | 6 | 500 | 3 | 200 |
  | **Scale** | $79 | ₹6,599 | 14 | Unlimited* | 3 | 1,000 |
  Yearly = 2 months free (mult by 10).
  *"Unlimited" = fair-use cap that covers the cost of the most expensive LLM calls; enforced as a soft cap with overage billing.
- The existing `subscription_tier` enum must change: drop `free`, add `launch`, `growth`, `scale`. Existing `starter`/`pro`/`business` mapped — migration required.
- Trial: 7-day trial of **Launch** tier, credit-card-required. No perpetual free.
- Geo routing: Indian IPs → Razorpay INR; everyone else → Stripe USD.

## 4. Inngest free tier — ACKNOWLEDGED
50k steps/mo covers early launch. Monitor in Inngest dashboard; plan to upgrade to paid tier or self-host at ~500 active goal-runs/day.

## 5. Stripe env-gated — CONFIRMED
Ship complete Stripe integration code; gate behind env vars. UI: USD users see "USD payments rolling out shortly — join waitlist or switch to INR" modal until keys land. Brief 30 must implement this fallback.

## 6. Agent framework — **SWITCHED from LangGraph to Agno**
User override: use **Agno** as the primary agent framework for most goals.

Implications (bindings for implementers):
- `rova-agent/` service uses Agno (`agno-agi/agno`, MPL-2.0) for agent definitions, tools, and memory.
- Durability model shifts: Agno doesn't ship LangGraph-style graph checkpointers, but it does ship **PgStorage** and **PgMemory** on Postgres. Use Supabase Postgres as the Agno storage backend. Long-running goal loops become **event-sourced + resumable via Inngest steps**, not via a single checkpointed graph run.
  - Inngest is now promoted from "scheduler" to **primary durability layer**: each state transition in the goal loop is a separate Inngest step that calls Agno to produce the next action. If the step crashes, Inngest retries it; Agno rehydrates session state from `PgStorage`.
  - This is the pattern `langchain-ai/social-media-agent` uses in spirit (human-in-loop nodes), just swapped to Agno primitives.
- **When to still use LangGraph:** if a goal's control flow genuinely requires a typed graph with branches and cycles that Agno's team/coordinator pattern cannot express cleanly. Document the case in an ADR before reaching for LangGraph. Default is Agno.
- Memory: Agno `PgMemory` + Agno sessions, both on Supabase. Vector store on Supabase pgvector. Two layers (short + long) still hold; schema in `12-data-model.md` stays; Agno reads/writes through adapters over those tables.
- Observability: Agno has its own telemetry; wire Langfuse via the OpenAI / Anthropic / Gemini SDK instrumentation (Agno calls these SDKs underneath). OTel spans wrap every Agno `agent.run()` call.
- Tools: Agno tool contract replaces LangGraph tool contract. Typed Python functions, `@tool` decorator. Same typed args, same cost-budget wrapper.

## Files that must be rewritten by the planner
- ADR `001-agent-framework.md` — decision now Agno, LangGraph as escape hatch.
- ADR `002-durability-layer.md` — Inngest promoted to primary; Agno `PgStorage` for session state; LangGraph checkpointer removed.
- ADR `005-memory-layer.md` — Agno memory primitives on Supabase pgvector.
- ADR `006-platform-adapter-pattern.md` — provider-pluggable per-platform-per-capability registry.
- ADR `008-billing-dual-gateway.md` — pricing tier redesign, no free plan.
- `00-plan/11-agent-runtime.md` — rewrite node-by-node spec in Agno terms (team of agents, tools, session, memory).
- `00-plan/12-data-model.md` — swap LangGraph checkpoint tables for Agno session/memory tables; keep everything else; update enum migration for new tiers.
- `00-plan/13-frontend-plan.md` — pricing page uses new tiers, no free CTA.
- `00-plan/14-billing.md` — pricing numbers, no free tier.
- `00-plan/16-adapters.md` — capability-flag provider registry; Zernio providers, custom providers for analytics/engagement.
- Brief `10-supabase-schema.md` — new enum + new agent storage tables for Agno.
- Brief `12-pricing-geo.md` — new tiers.
- Brief `20-python-service-foundation.md` — Agno + Inngest durability; drop LangGraph checkpointer wiring.
- Brief `21-zernio-adapter-layer.md` — now `-platform-adapter-layer`; explain the pluggable registry; LinkedIn analytics provider = custom (scraper) not Zernio; Instagram analytics provider = Meta Graph API or custom.
- Brief `22-agent-tools.md` — Agno `@tool` decorator signature replaces LangGraph tool signature.
- Brief `23-agent-prompts.md` — Agno system-prompt + description + instructions conventions.
- Brief `24-agent-graph-f07.md` → rename conceptually to `-agent-f07.md`; Agno Team of agents for F-07.
- Brief `25-agent-graph-f08.md` → same treatment for F-08.
- Brief `26-memory-learning.md` — Agno `PgMemory` + pgvector.
- Brief `27-inngest-workflows.md` — Inngest is now the durability backbone, not just trigger.
- Brief `30-billing-razorpay-stripe.md` — new tier matrix; env-gated Stripe fallback UI.

## What does NOT change
- Python still the runtime, FastAPI still the HTTP shell.
- Modal still the host.
- Langfuse still the LLM observability.
- Supabase still the DB / auth / pgvector.
- Inngest still the scheduler.
- Tavily + Firecrawl still the discovery tools.
- PRINCIPLES.md still binding.
- Goal set: F-07 primary, F-08 secondary.
- Cold-LinkedIn deeplink approach.
- 14 platforms in UI, 2 live in backend.
