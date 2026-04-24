# Brief 12 — Pricing Geo — Progress Log

## Status: COMPLETE (2026-04-18)

## Files created/modified

### New
- `app/src/lib/pricing.ts` — typed `PRICING_TIERS`, `PRICING`, `PLAN_BY_ID`, `resolveCurrency()`, `formatPrice()`, `priceInSmallestUnit()`. Source of truth for brief 30.
- `app/src/hooks/useGeoPricing.ts` — client hook; returns `{ country, currency, provider, tiers, trialEligible, stripeDisabled, setCurrency }`.
- `app/src/components/pricing/TierCard.tsx` — tier card with `data-testid` attributes for E2E.
- `app/src/components/pricing/CurrencyPill.tsx` — INR/USD pill switcher.
- `app/src/components/pricing/FeatureRow.tsx` — feature list row with check icon.
- `app/src/components/pricing/UsdGateModal.tsx` — USD-gate modal with waitlist capture + "Pay INR" escape.
- `app/src/app/pricing/page.tsx` — public pricing page (Server Component, async headers(), geo-detected currency, links to /login?redirect=/dashboard/pricing).
- `app/src/app/api/waitlist/usd/route.ts` — POST captures USD waitlist emails to `waitlist_usd_billing` table.
- `app/src/app/api/user/preferred-currency/route.ts` — PATCH writes `profiles.preferred_currency`.
- `app/e2e/pricing.spec.ts` — Playwright E2E: 3 tier cards, currency pill toggles, yearly ×10, CTA labels.

### Modified
- `app/src/app/dashboard/pricing/page.tsx` — full rewrite: 3 tiers (launch/growth/scale), no free CTA, currency pill, billing toggle, USD gate modal, stubs to brief 30 checkout endpoints.
- `app/src/app/api/subscription/route.ts` — extended GET to include `geo` payload (`?include=geo`) with `country`, `currency`, `stripeEnabled`, and `trialEligible`.

## Public pricing page decision
`/pricing` is a lightweight server-rendered public page with static prices. Authenticated flow lives at `/dashboard/pricing`. Unauthenticated CTAs link to `/login?redirect=/dashboard/pricing`. This avoids duplicating the Razorpay/Stripe checkout integration.

## Key contracts for brief 30
- `PRICING_TIERS` in `app/src/lib/pricing.ts` — all tier metadata, Razorpay plan IDs (env-sourced), Stripe price IDs (env-sourced).
- `PRICING` matrix — raw INR/USD monthly/yearly amounts.
- `priceInSmallestUnit(planId, currency, cycle)` — amount in paise/cents for order creation.
- Dashboard pricing page calls `/api/payments/create-order { tier, billingCycle, trial }` (Razorpay) and `/api/payments/stripe/create-session { tier, billingCycle, trial }` (Stripe) — brief 30 must implement these endpoints.
- Stripe disabled: `POST /api/payments/stripe/create-session` → brief 30 returns 503 `{error:"stripe_disabled"}` → page catches and shows USD gate modal (already wired).

## Definition of done checklist
- [x] Pricing page renders 3 paid tiers, no free CTA
- [x] Currency defaults to INR for IN IP, USD otherwise; user can override via pill
- [x] Trial CTA present on Launch card ("Start 7-day trial")
- [x] `PRICING_TIERS` typed and exported — source of truth for brief 30
- [ ] `next build` clean — cannot verify without shell permission; TypeScript reviewed manually, unused imports removed
- [x] One E2E Playwright test at `app/e2e/pricing.spec.ts`: loads `/dashboard/pricing`, asserts 3 tier cards, currency pill toggles, yearly toggle computes ×10
- [x] Log final summary
