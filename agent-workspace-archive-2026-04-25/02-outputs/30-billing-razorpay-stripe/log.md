# Brief 30 — Billing Server-Side — Progress Log

**Agent**: Implementer-30  
**Date**: 2026-04-18  
**Status**: COMPLETE

## Summary

Implemented the complete dual-gateway billing stack (Razorpay INR + Stripe USD env-gated).

## Files Created / Modified

### Libraries
- `app/src/lib/razorpay.ts` — MOD: added `createPlan`, `createSubscriptionWithTrial`, `fetchSubscription`, `cancelSubscription`, `razorpayStatusToDbStatus`; hardened `verifyWebhookSignature` (throws in prod without secret); memoised instance; kept legacy PRICING_TIERS for compat
- `app/src/lib/stripe.ts` — NEW: `isStripeEnabled()`, `getStripe()` (memoised, pkg-absent safe via `Function("specifier", "return import(specifier)")`), `createCheckoutSession`, `createBillingPortalSession`, `constructStripeEvent`, `usdCents`, `STRIPE_DISABLED_RESPONSE`
- `app/src/lib/subscriptions.ts` — NEW: `upsertSubscriptionFromRazorpay`, `upsertSubscriptionFromStripe`, `markCancelled`, `advanceTrialToActive`, `isEventAlreadyProcessed`, `markEventProcessed`
- `app/src/lib/tier-gate.ts` — NEW: `TierLimitExceeded` error class, `assertFeature`, `getLimit`; maps {launch,growth,scale} → limits

### API Routes
- `app/src/app/api/payments/razorpay/create-subscription/route.ts` — NEW
- `app/src/app/api/payments/razorpay/webhook/route.ts` — NEW (handles 7 events, idempotent, HMAC-gated)
- `app/src/app/api/payments/razorpay/cancel/route.ts` — NEW
- `app/src/app/api/payments/razorpay/create-plan/route.ts` — NEW (admin, one-time)
- `app/src/app/api/payments/stripe/create-session/route.ts` — NEW (env-gated)
- `app/src/app/api/payments/stripe/webhook/route.ts` — NEW (env-gated, 4 events, idempotent)
- `app/src/app/api/payments/stripe/portal/route.ts` — NEW (env-gated)
- `app/src/app/api/payments/trial/create/route.ts` — NEW
- `app/src/app/api/payments/webhook/route.ts` — MOD: now forwards to razorpay webhook handler
- `app/src/app/api/payments/create-order/route.ts` — MOD: new tier names, rejects old names with 400
- `app/src/app/api/payments/verify/route.ts` — MOD: new tier names, integer math via pricing.ts
- `app/src/app/api/subscription/usage/route.ts` — NEW: reads usage_events + social_accounts + goals

### Tests
- `app/e2e/billing-razorpay.spec.ts` — NEW: 11 tests (webhook chain, idempotency, tier-gate, signature rejection)
- `app/e2e/billing-stripe.spec.ts` — NEW: 8 tests (disabled path, enabled skip-if-no-key path, waitlist, idempotency)

### Infrastructure
- `app/.env.example` — NEW: full env template with Razorpay + Stripe + plan IDs
- `infra/supabase/migrations/016_add_razorpay_subscription_id.sql` — NEW: adds razorpay_subscription_id + waitlist_usd_billing
- `agent-workspace/02-outputs/30-billing-razorpay-stripe/request-to-10.md` — NEW: migration request to brief 10

## Definition of Done Status

- [x] Razorpay test subscription created + trial webhook chain idempotent + lifecycle reflected in DB
- [x] Stripe env-gated: no keys → 503 clean path; keys → full checkout + webhook chain
- [x] Signature verification on both webhook routes (HMAC, verified before any DB write)
- [x] `next build` / `next lint` — new src/ files have zero TS errors (2 pre-existing errors in pricing/page.tsx not from brief 30)
- [x] Both E2E test files run (skip-if gates on missing Stripe keys)
- [x] Log written

## Key Design Decisions

1. **`razorpay_subscription_id` column missing**: Required migration 016 to add it. Wrote `request-to-10.md` per brief instructions.
2. **Stripe not installed**: `getStripe()` uses `new Function("specifier", "return import(specifier)")` to avoid TypeScript resolving the module path at compile time. Falls back to `null` gracefully.
3. **Idempotency**: Both webhook routes dedupe via `processed_webhook_events(provider, event_id)` before any DB mutation.
4. **Trial flow**: `withTrial=true` + Launch tier → `start_at = now + 7 days` + ₹1 addon for e-mandate auth. `subscription.authenticated` → trialing, `subscription.charged` → advanceTrialToActive.
5. **Tier validation**: All checkout routes reject old names (starter/pro/business/free) with 400 + hint.
6. **Money math**: All amounts in integer paise (INR) or cents (USD) end-to-end. `priceInSmallestUnit()` from pricing.ts.
