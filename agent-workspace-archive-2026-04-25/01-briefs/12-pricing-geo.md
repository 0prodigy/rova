# Brief 12 — Pricing Page (Geo-Routed INR + USD, No Free Plan, 7-Day Trial)

## Model + thinking level
Sonnet, standard thinking.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/13-frontend-plan.md` §3
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/14-billing.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/008-billing-dual-gateway.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/000-decision-updates-2026-04-18.md` §3, §5
- Existing `app/src/app/dashboard/pricing/page.tsx`, `app/src/lib/razorpay.ts`

## OSS inspiration
- Stripe's [`stripe-samples/checkout-single-subscription`](https://github.com/stripe-samples/checkout-single-subscription).
- Razorpay [`razorpay/razorpay-node`](https://github.com/razorpay/razorpay-node).

## Scope
1. `app/src/lib/pricing.ts` — single source of truth for the three-tier matrix:
   ```ts
   export const PRICING = {
     launch: { inr: { m: 1599, y: 15990 }, usd: { m: 19, y: 190 } },
     growth: { inr: { m: 3299, y: 32990 }, usd: { m: 39, y: 390 } },
     scale:  { inr: { m: 6599, y: 65990 }, usd: { m: 79, y: 790 } },
   } as const;
   ```
   **No `free` entry.** Export tier → `{ accounts, ai_per_month, goals, actions_per_day }` limits per ADR-008.
2. Server component reads `x-vercel-ip-country`, `profiles.preferred_currency` override, and renders three tier cards. Launch card shows **"Start 7-day trial"** primary CTA (card-on-file); others "Subscribe".
3. Currency pill switcher ("Pay in INR ↔ Pay in USD") writes `profiles.preferred_currency`.
4. USD + Stripe disabled: on CTA click open modal "USD payments rolling out shortly — pay in INR via Razorpay now, or join the USD waitlist." Two buttons: **Pay INR** (flips currency) / **Join USD waitlist** (POST `/api/waitlist/usd`).
5. USD + Stripe enabled: POST `/api/payments/stripe/create-session { tier, billingCycle, trial }` → redirect.
6. Razorpay path aligned to tiers `launch/growth/scale`; trial flow uses Razorpay test key setup token (research in brief 30).
7. Client hook `useGeoPricing()` returns `{ country, currency, provider, tiers, trialEligible }`.

## Out of scope
- Stripe webhook handler + Billing Portal (brief 30).
- Razorpay trial lifecycle implementation (brief 30).

## Files to create/modify
- NEW `app/src/lib/pricing.ts`
- NEW `app/src/hooks/useGeoPricing.ts`
- MOD `app/src/app/dashboard/pricing/page.tsx`
- MOD `app/src/app/api/payments/create-order/route.ts`
- NEW `app/src/app/api/payments/stripe/create-session/route.ts`
- NEW `app/src/lib/stripe.ts` (exports `isStripeEnabled`, `getStripe()`)
- NEW `app/src/app/api/waitlist/usd/route.ts`

## Contract
- All tier names are `'launch'|'growth'|'scale'`. Old `starter/pro/business/free` rejected with 400.
- Stripe routes 503 `{error:"stripe_disabled"}` when gated.
- OTel span + structured logs on every route.
- `?country=US` override works for dev.

## Definition of done
- [ ] INR path: test Razorpay charge works for Launch monthly + Scale yearly.
- [ ] 7-day Launch trial CTA creates a pending `subscriptions` row with `status='trialing'`.
- [ ] USD + disabled path: modal opens with two buttons; waitlist capture persists.
- [ ] USD + enabled path (dummy key): returns Stripe Checkout URL.
- [ ] Currency pill persists choice to `profiles.preferred_currency`.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/12-pricing-geo/log.md`
