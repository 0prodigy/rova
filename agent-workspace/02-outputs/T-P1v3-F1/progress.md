# T-P1v3-F1 Progress

## What changed

### Backend (rova-agent)
Deleted 12 legacy pre-pivot tool modules from `rova-agent/src/rova_agent/tools/`:
- budgets.py, common.py, drafting.py, generate_post.py, guardrails_shim.py
- media.py, memory.py, observations.py, questions.py, queue.py, search.py
- types.py (deviation: not in brief list, only used by deleted files — deleted)

Updated `tools/__init__.py`:
- Removed entire `try/except ImportError` legacy import block
- Cleaned up docstring (removed "Legacy pre-pivot exports" note)
- B2 shell/file tools preserved

### Frontend (app)
Deleted:
- `api/payments/` — 11 routes (stripe: create-session, portal, webhook; razorpay: webhook, cancel, create-plan, create-subscription; + create-order, trial/create, verify, webhook)
- `api/subscription/` — 2 routes (route.ts, usage/route.ts)
- `dashboard/settings/billing/page.tsx`
- `components/handoff/` — Shell.tsx, Dashboard.tsx, Data.tsx, Icons.tsx
- `lib/stripe.ts`, `lib/razorpay.ts`, `lib/pricing.ts`, `lib/subscriptions.ts`, `lib/tier-gate.ts`
- `hooks/useSubscription.ts`, `hooks/useGeoPricing.ts`
- `e2e/billing-razorpay.spec.ts`, `e2e/billing-stripe.spec.ts`, `e2e/pricing.spec.ts`
- `e2e/handoff-rebuild.spec.ts`, `e2e/compose-unified-approval.spec.ts`
- `e2e/media-image-gen.spec.ts`, `e2e/media-video-gen.spec.ts`

Modified:
- `dashboard/layout.tsx` — stripped Sidebar/Topbar from Shell.tsx, minimal AuthGuard shell remains
- `dashboard/page.tsx` — replaced Dashboard component usage with `redirect("/dashboard/goals")`
- `goals/new/wizard-chat.tsx` — removed useSubscription/PRICING_TIERS imports, replaced with FREE_TIER_GOAL_CAP constant (already defined in file)
- `api/user/preferred-currency/route.ts` — inlined `Currency = "INR" | "USD"` type, removed pricing import
- `package.json` — removed `razorpay` dep

## Contract deviations
1. `types.py` deleted: Not on brief's explicit list but only imported by deleted legacy files. Safe removal.
2. `tier-gate.ts` deleted: Not on brief's list but imported from `@/lib/pricing` (deleted). Zero external consumers found.
3. `/api/subscription/*` deleted: Brief listed `/api/payments/*` only, but subscription routes were stripe/razorpay-coupled and only consumed by `useSubscription` (deleted). Flagged.
4. Pre-pivot e2e billing/pricing/handoff/media test specs deleted: Not on brief list but caused lint errors and referenced deleted code.

## How to run
```bash
# Backend
cd rova-agent && uv run pytest tests/tools/ -q

# Frontend  
cd app && npm run build
cd app && npm run lint

# Acceptance grep
grep -rn "/dashboard/analytics\|/dashboard/compose\|/dashboard/posts\|/dashboard/payments\|/api/payments" app/src/
```

## Known limitations
- `npm run lint` shows 19 pre-existing errors (down from 21 before this work). These are in kept files (`login/page.tsx`, `page.tsx`, agent routes, hooks) and predate this ticket.
- `dashboard/layout.tsx` has no sidebar/topbar; full nav shell will be rebuilt in P2 UI wave.
- `/dashboard` now redirects to `/dashboard/goals` instead of showing a dashboard view.
