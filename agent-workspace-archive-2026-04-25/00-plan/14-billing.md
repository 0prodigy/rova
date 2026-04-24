# Billing — Razorpay (INR) + Stripe (USD), Geo-Routed, No Free Plan

Status: LOCKED. Razorpay keys provided; Stripe keys pending.

## 1. Principles

- Money correctness > elegance. HMAC on every webhook. Idempotency keys everywhere.
- Single source of truth: `subscriptions` table; `profiles.subscription_tier` is a mirror updated in the same txn.
- Razorpay live, Stripe code complete but env-gated.
- **No free plan.** 7-day trial of Launch with card-on-file instead.

## 2. Geo routing

Edge middleware reads `x-vercel-ip-country`. Pricing server component picks currency:

```ts
const country = headers().get('x-vercel-ip-country') ?? 'IN';
const override = profile?.preferred_currency;
const currency = override ?? (country === 'IN' ? 'INR' : 'USD');
```

A user-visible pill switcher on the pricing page also writes `profiles.preferred_currency`.

## 3. Pricing matrix (single source of truth)

`app/src/lib/pricing.ts`:

```ts
export const PRICING = {
  launch: { inr: { m: 1599, y: 15990 }, usd: { m: 19, y: 190 } },
  growth: { inr: { m: 3299, y: 32990 }, usd: { m: 39, y: 390 } },
  scale:  { inr: { m: 6599, y: 65990 }, usd: { m: 79, y: 790 } },
} as const;
```

Yearly = monthly × 10.

## 4. Trial

- Offered only on **Launch**.
- 7-day, card-on-file (Razorpay setup token / Stripe Checkout with trial params).
- On day 8: auto-charge Launch monthly; if payment fails → `status='expired'` grace window.
- `subscriptions.status` gains `'trialing'` effective value (reuse `pending` → map to trialing in UI).
- Users can cancel trial anytime; access continues until day 7 end.

## 5. Razorpay flow (extended)

- Write `subscriptions.billing_provider='razorpay'`.
- Idempotency receipt: `rova_{user_id}_{tier}_{cycle}_{yyyymm}`.
- Webhook HMAC verification required (`RAZORPAY_WEBHOOK_SECRET`). Dedupe via `processed_webhook_events`.
- Endpoints unchanged: `/api/payments/create-order`, `/verify`, `/webhook`.
- Tier names: `launch` / `growth` / `scale` (not the old starter/pro/business).

## 6. Stripe flow (env-gated; implement fully, ship gated)

- `POST /api/payments/stripe/create-session { tier, billingCycle, trial:boolean }` → Stripe Checkout URL.
- Trial flag sets `subscription_data.trial_period_days=7` when `tier='launch' && trial=true`.
- Webhook `/api/payments/stripe/webhook` handles `checkout.session.completed`, `customer.subscription.updated/deleted`, `invoice.payment_failed`.
- Billing Portal `/api/payments/stripe/portal`.
- **Env gate:** `isStripeEnabled()` reads `STRIPE_SECRET_KEY`. False → all Stripe routes 503 `{error:"stripe_disabled"}`; UI renders fallback modal (join USD waitlist / switch to INR).

## 7. Subscription lifecycle

- Active while `current_period_end > now() AND status IN ('active','trialing')`.
- Inngest `billing.reconcile` daily cron auto-transitions expired rows.
- Tier downgrade at period end.

## 8. Tier enforcement (`lib/tier-gate.ts`)

```ts
export function assertFeature(user, feature): void {
  // maps tier -> { accounts, ai_per_month, agent_runs, actions_per_day, features:[] }
  // throws TierLimitExceeded with upgrade CTA
}
```

Enforced at:
- `POST /api/accounts` — account count cap
- `POST /api/generate/*` — AI/month cap
- `POST /api/agent/runs` — active agent cap
- Agent tool entry — per-day actions cap + budget cap

## 9. E2E tests

- **Razorpay happy path** — create order + verify + tier update for Launch monthly + yearly.
- **Razorpay trial flow** — day-0 card-on-file + day-8 auto-charge simulation.
- **Stripe happy path** (skipped when gated) — Checkout redirect + webhook replay fixture.
- **Webhook replay safety** — duplicate event → single row.

## 10. Reporting

- `/dashboard/agent/usage` — subscription-linked cost aggregates.
- Grafana — MRR, churn, trial-conversion, failed webhooks, avg cost-per-run.
