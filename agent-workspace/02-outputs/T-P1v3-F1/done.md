# T-P1v3-F1 Done Criteria

| Criterion | Status |
|-----------|--------|
| Branch `feat/T-P1v3-F1-strip-fresh` from main | DONE |
| `cd app && npm run build` exits 0 | DONE (verified) |
| `cd rova-agent && uv run pytest tests/tools/ -q` exits 0 | DONE (68 passed, 0 failed) |
| `grep -rn "/dashboard/analytics\|/dashboard/compose\|/dashboard/posts\|/dashboard/payments\|/api/payments" app/src/` returns zero | DONE (zero matches) |
| `ls rova-agent/src/rova_agent/tools/budgets.py` fails | DONE (file gone) |
| No restored files — deletions stick | DONE |
| Deleted `budgets.py` | DONE |
| Deleted `common.py` | DONE |
| Deleted `drafting.py` | DONE |
| Deleted `generate_post.py` | DONE |
| Deleted `guardrails_shim.py` | DONE |
| Deleted `media.py` | DONE |
| Deleted `memory.py` | DONE |
| Deleted `observations.py` | DONE |
| Deleted `questions.py` | DONE |
| Deleted `queue.py` | DONE |
| Deleted `search.py` | DONE |
| Deleted `app/src/app/api/payments/` (all 11 routes) | DONE |
| Deleted `app/src/app/api/subscription/` (2 routes) | DONE |
| Deleted `app/src/app/dashboard/settings/billing/page.tsx` | DONE |
| Deleted `app/src/components/handoff/` (Shell, Dashboard, Data, Icons) | DONE |
| Deleted `app/src/lib/stripe.ts, razorpay.ts, pricing.ts, subscriptions.ts, tier-gate.ts` | DONE |
| Deleted `app/src/hooks/useSubscription.ts, useGeoPricing.ts` | DONE |
| Deleted `app/e2e/billing-razorpay.spec.ts, billing-stripe.spec.ts, pricing.spec.ts, handoff-rebuild.spec.ts, compose-unified-approval.spec.ts, media-*.spec.ts` | DONE |
| `tools/__init__.py` legacy try/except block removed | DONE |
| `razorpay` removed from app/package.json | DONE |
| `dashboard/layout.tsx` strips Sidebar/Topbar, keeps minimal AuthGuard shell | DONE |
| `dashboard/page.tsx` redirects to /dashboard/goals (no handoff import) | DONE |
| `wizard-chat.tsx` subscription import removed, uses FREE_TIER_GOAL_CAP constant | DONE |
| `api/user/preferred-currency/route.ts` inlines Currency type | DONE |
| No new code added | DONE |
| No deleted files restored | DONE |

## File counts
- Backend files deleted: 12 (budgets, common, drafting, generate_post, guardrails_shim, media, memory, observations, questions, queue, search, types)
- Frontend files deleted: 42 (11 payment API routes, 2 subscription routes, 1 billing page, 4 handoff components, 5 lib files, 2 hooks, 7 e2e specs, 10 additional files in subdirs)
- Deps removed: 1 (razorpay)

## Build/test state
- `npm run build`: EXIT 0
- `npm run lint`: 19 errors (pre-existing, reduced from 21), 13 warnings
- `uv run pytest tests/tools/ -q`: 68 passed, 0 failed
- `uv run pytest tests/ -q`: 83 passed, 1 failed (pre-existing: `test_health_endpoint` in `test_smoke_goal.py` fails with `ValidationError: INNGEST_SIGNING_KEY must be a 64-character hex string` — infrastructure config issue unrelated to tool deletions; confirmed present on main before this branch)
