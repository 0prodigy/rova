# ADR 008 — Billing: Razorpay (INR) + Stripe (USD), Geo-Routed, No Free Plan

## Context
Primary market is India; global customers expected. User provided Razorpay test keys; Stripe keys pending. 2026-04-18 decision update redesigns pricing: **no free plan**, three paid tiers with a 7-day trial of the entry tier.

## Decision
Three paid tiers only. Yearly = 10× monthly (= 2 months free).

| Tier    | USD / mo | USD / yr | INR / mo | INR / yr | Accounts | AI generations | Active goals | Agent actions / day |
|---------|----------|----------|----------|----------|----------|----------------|---------------|---------------------|
| Launch  | $19      | $190     | ₹1,599   | ₹15,990  | 2        | 100            | 1             | 50                  |
| Growth  | $39      | $390     | ₹3,299   | ₹32,990  | 6        | 500            | 3             | 200                 |
| Scale   | $79      | $790     | ₹6,599   | ₹65,990  | 14       | Unlimited\*    | 3             | 1,000               |

\* "Unlimited" = fair-use cap that covers the cost of the most expensive LLM calls; enforced as a soft cap with overage billing.

**Trial:** 7-day free trial of the **Launch** tier. Credit-card-required (card on file). Auto-converts to paid Launch on day 8 unless cancelled. No perpetual free plan.

**Geo routing:** Vercel edge header `x-vercel-ip-country` → `IN` gets Razorpay INR, everyone else gets Stripe USD. User can override in Settings (`profiles.preferred_currency` + explicit "Pay in USD/INR" toggle on pricing page).

**Stripe env-gating:** while `STRIPE_SECRET_KEY` is absent, USD users see a modal: "USD payments rolling out shortly — pay in INR via Razorpay now, or join the USD waitlist." All Stripe server routes 503 with `{error:"stripe_disabled"}` and the waitlist route captures the email. Razorpay remains fully live throughout.

## Subscription tier enum migration
Old: `'free','starter','pro','business'`. New: `'launch','growth','scale'`. Data migration:
- `free` → **blocked** (affected users prompted to start Launch trial; see migration plan in `12-data-model.md`).
- `starter` → `launch`
- `pro` → `growth`
- `business` → `scale`

## Consequences
- `subscriptions` + `profiles.subscription_tier` use the new enum; zero-downtime migration via `ADD VALUE` then `DROP VALUE`-via-new-type swap (documented in migration).
- `lib/pricing.ts` is the single source of truth; brief 12 rewrites the matrix.
- Single webhook hardening path per provider; both gated behind HMAC verification + `processed_webhook_events` dedupe table.
- Launch does not block on Stripe keys — Razorpay INR customers can transact immediately.

## Alternatives rejected
- **Keep a free tier for acquisition.** User override: no free plan. Trial instead.
- **Razorpay International** for USD — worse UX vs Stripe for US/EU.
- **Paddle (MoR)** — heavier integration; defer.
- **Stripe only** — ignores INR-preferred Indian market.

## Refs
- Decision update: `agent-workspace/04-decisions/000-decision-updates-2026-04-18.md` §3
- `agent-workspace/00-plan/14-billing.md`
