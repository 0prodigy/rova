# Brief 30 — Billing Server-Side (Razorpay hardening + Stripe full env-gated impl + 7-day trial)

## Model + thinking level
Sonnet.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/14-billing.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/008-billing-dual-gateway.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/000-decision-updates-2026-04-18.md` §3, §5
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/stripe-geo-webhook-next16.md`
- Existing: `app/src/lib/razorpay.ts`, `app/src/app/api/payments/*`

## OSS inspiration
- `stripe-samples/checkout-single-subscription` — webhook verification, Checkout session shape (adapt to Next 16 route handlers).
- Razorpay-node README.

## Scope
1. **Tier matrix is `{launch, growth, scale}`. No `free`.** Reject old tier names with 400. Use `lib/pricing.ts` as source of truth.
2. Harden Razorpay:
   - Require `RAZORPAY_WEBHOOK_SECRET` in prod.
   - Idempotency via `processed_webhook_events(provider, event_id)` (migration 013).
   - Write `subscriptions.billing_provider='razorpay'`.
   - Tier rename: map incoming tier names to `{launch/growth/scale}`; existing test Razorpay key from env.
3. **7-day Launch trial flow (Razorpay)**:
   - Create order with amount=₹0 + setup token linking card on file.
   - Insert `subscriptions` row `status='trialing'`, `current_period_end = now()+7d`.
   - Inngest `billing.trial_expire` 7-day delay → creates real order for Launch monthly; on payment success flip `status='active'`; on failure → `status='expired'`.
4. Implement Stripe (env-gated):
   - `lib/stripe.ts` — client, `isStripeEnabled()`, price-id map per tier + cycle (env vars `STRIPE_PRICE_LAUNCH_M_USD` etc).
   - `POST /api/payments/stripe/create-session` — supports `{tier, billingCycle, trial:boolean}`. Trial sets `subscription_data.trial_period_days=7` (Launch-only).
   - `POST /api/payments/stripe/webhook` — HMAC verify; handle `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.payment_failed`. Upsert `subscriptions` atomically with `profiles.subscription_tier`. Idempotent via `processed_webhook_events`.
   - `POST /api/payments/stripe/portal` — Billing Portal.
   - Env-gated: all Stripe routes 503 `{error:"stripe_disabled"}` when `!isStripeEnabled()`.
   - **Fallback UI spec (when disabled)**: brief 12 renders modal "USD payments rolling out shortly — pay in INR via Razorpay now, or join the USD waitlist." This brief wires `POST /api/waitlist/usd` (email capture → `waitlist_usd_billing` table).
5. Tier enforcement helper `lib/tier-gate.ts` — maps `{launch, growth, scale}` → limits `{accounts, ai_per_month, agent_runs, actions_per_day}`. Throws `TierLimitExceeded` with upgrade metadata.
6. E2E tests:
   - Razorpay: test-mode order + verify via signed payload stub for Launch monthly and Scale yearly.
   - Razorpay trial: day-0 + day-8 auto-convert simulation via Inngest test harness.
   - Stripe: signed webhook replay from fixture JSON; duplicate event → single row.
   - Env-disabled Stripe: route returns 503; fallback modal seen in pricing test (brief 12 coordinated).

## Out of scope
- Pricing UI (brief 12).
- Invoices UI.
- Plan-change proration.

## Files to create/modify
- MOD `app/src/app/api/payments/webhook/route.ts` (Razorpay hardening)
- MOD `app/src/app/api/payments/create-order/route.ts`
- MOD `app/src/app/api/payments/verify/route.ts`
- NEW `app/src/app/api/payments/trial/create/route.ts`
- NEW `app/src/app/api/payments/stripe/create-session/route.ts`
- NEW `app/src/app/api/payments/stripe/webhook/route.ts`
- NEW `app/src/app/api/payments/stripe/portal/route.ts`
- NEW `app/src/app/api/waitlist/usd/route.ts`
- NEW `app/src/lib/stripe.ts`
- NEW `app/src/lib/tier-gate.ts`
- MOD `app/src/lib/razorpay.ts` (idempotency + trial token)
- MOD `infra/supabase/migrations/013_subscription_extensions.sql` (ensure `processed_webhook_events` + `waitlist_usd_billing` + `profiles.trial_eligible`)
- NEW `app/tests/e2e/razorpay.spec.ts`
- NEW `app/tests/e2e/razorpay-trial.spec.ts`
- NEW `app/tests/e2e/stripe.spec.ts`

## Contract
- `isStripeEnabled()=false` → all Stripe routes 503 `{error:"stripe_disabled"}`.
- Webhook endpoints return 200 fast after dedupe; heavy work kicked to Inngest via `rova/billing.sync`.
- `subscriptions` insert is atomic with `profiles.subscription_tier` update.
- Tier names: only `{launch, growth, scale}` accepted.

## Definition of done
- [ ] Razorpay: test payment → tier active in DB.
- [ ] Razorpay 7-day trial: `status='trialing'` on day 0; auto-charge test on day-8 flips to active.
- [ ] Stripe: replayed fixture → tier active; duplicate replay → no change.
- [ ] Stripe disabled: 503 + waitlist capture works.
- [ ] Tier-gate test: Launch user blocked from Growth feature with upgrade link.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/30-billing-razorpay-stripe/log.md`
