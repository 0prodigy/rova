# Frontend Plan — Rova rebrand + new pages

Status: LOCKED for Wave 1.

## 1. Rebrand mapping

All user-facing SocialClaw references -> **Rova**. Domain `zernio.com` stays as legacy alias but UI says Rova throughout. Zernio referenced only in Settings → "Connected via Zernio" footer + API-key input label.

Touch points (non-exhaustive):
- `app/src/app/layout.tsx` — title, OG tags
- `app/src/app/page.tsx` — landing
- `app/src/app/dashboard/components/sidebar.tsx`
- `app/README.md`
- `app/package.json`
- any literal `SocialClaw`

Design handoff: `agent-workspace/03-context/rova-designs/`. Recreate visual look; do not copy internal structure.

## 2. New routes (App Router)

```
app/src/app/
  dashboard/
    goals/
      page.tsx
      f07/page.tsx
      f08/page.tsx
      new/[slug]/page.tsx
    agent/
      runs/page.tsx
      runs/[id]/page.tsx
      usage/page.tsx
    approvals/page.tsx
    accounts/page.tsx
    pricing/page.tsx
    settings/
      page.tsx
      billing/page.tsx
      zernio/page.tsx
      memory/page.tsx
```

## 3. Pricing page (INR + USD, geo-routed, no free plan)

**Detection:** Next.js middleware reads `x-vercel-ip-country`. `IN` → INR/Razorpay. Else → USD/Stripe (env-gated). User can flip via a pill-switcher "Pay in INR ↔ Pay in USD"; choice persists to `profiles.preferred_currency`.

**Three paid tiers, 7-day Launch trial with card-on-file:**

| Tier    | INR / mo | INR / yr | USD / mo | USD / yr | Accounts | AI gen/mo | Active goals | Actions / day |
|---------|----------|----------|----------|----------|----------|-----------|---------------|----------------|
| Launch  | ₹1,599   | ₹15,990  | $19      | $190     | 2        | 100       | 1             | 50             |
| Growth  | ₹3,299   | ₹32,990  | $39      | $390     | 6        | 500       | 3             | 200            |
| Scale   | ₹6,599   | ₹65,990  | $79      | $790     | 14       | Unlimited*| 3             | 1,000          |

\* soft cap with overage billing.

Primary CTA on Launch card: **"Start 7-day trial"** (requires card). Secondary CTA on Growth/Scale: "Subscribe". Yearly toggle switches to the `/yr` column; yearly = 10× monthly.

**Stripe env-gate fallback UI:** when `STRIPE_SECRET_KEY` absent, USD users see a modal on CTA click:
> "USD payments rolling out shortly. Pay in INR via Razorpay now, or join the USD waitlist." — two buttons: **Pay INR** (switches currency) / **Join USD waitlist** (email capture → `waitlist_usd_billing` table).

Razorpay always live.

## 4. 14-platform accounts grid

Same grid as before. Live adapters: LinkedIn, Instagram. All others `coming_soon`. Per-tile capability chips now come from the capability-flag provider registry (ADR-006) via `GET /api/adapters` — e.g., LinkedIn tile shows "Posts · Comments · DMs (1st°) · Follow · Analytics (scraper) · Search (Tavily)".

## 5. Agent observation log UI

`/dashboard/agent/runs/[id]` — unchanged shape, but each row now shows which Inngest step + attempt produced the observation, with a link to the sibling Langfuse traces for retries.

## 6. Approval queue UI

Unchanged. `linkedin_connect_deeplink` approve still auto-copies note + opens LinkedIn.

## 7. Goal setup wizard

Unchanged four-step flow. Trial users see a "Trial day X / 7" ribbon.

## 8. Usage UI

`/dashboard/agent/usage` — per-category stacked bar now includes `scraper_call` and `meta_graph_call` provider categories.

## 9. Design system

- Additions: `<TierBadge>` (Launch / Growth / Scale), `<TrialRibbon>`, `<CurrencyPill>`, `<ProviderBadge>` (shows which provider served a capability on the Accounts grid tooltip).

## 10. Client hooks

- `useAgentRuns()`, `useObservations(runId)`, `useApprovalQueue()`, `useUsage()` unchanged.
- `useGeoPricing()` — now returns `{ country, currency, provider, tiers, trialEligible }`. Reads `profiles.preferred_currency` override.
- `useTrial()` — exposes `{ inTrial, daysRemaining, cancelTrial() }`.

## 11. Non-goals (shipped as "Coming soon")

- F-04/05/06 studio
- Goals #3–#6
- Analytics dashboard
- Team/collaboration
