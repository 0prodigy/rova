# T-P1v3-F1 Strip Plan

## Actual delete targets (ground-truthed via ls/grep)

### Backend — rova-agent/src/rova_agent/tools/
Delete (all only used by each other):
- budgets.py, common.py, drafting.py, generate_post.py, guardrails_shim.py
- media.py, memory.py, observations.py, questions.py, queue.py, search.py
- types.py (only imported by legacy files above; not on brief list but safe — deviation noted)
Update tools/__init__.py: drop the try/except legacy block, clean up docstring.

### Frontend — dashboard routes
- settings/billing/ (only billing dir; settings/ root is KEEP)

### Frontend — API routes
- app/src/app/api/payments/ (all: stripe/, razorpay/, create-order/, trial/, verify/, webhook/)
- app/src/app/api/subscription/ (stripe/razorpay-coupled; used only by useSubscription which is payments-only)
  NOTE: wizard-chat.tsx imports useSubscription — remove that import, strip tier gate usage

### Frontend — components
- app/src/components/handoff/ (Shell.tsx, Dashboard.tsx, Data.tsx, Icons.tsx — pre-pivot SocialClaw)
  NOTE: dashboard/layout.tsx imports Sidebar/Topbar from Shell — strip those imports, keep minimal layout
  NOTE: dashboard/page.tsx imports Dashboard from handoff — simplify to redirect/stub

### Frontend — lib and hooks
- app/src/lib/stripe.ts, razorpay.ts, pricing.ts, subscriptions.ts
- app/src/hooks/useSubscription.ts, useGeoPricing.ts

### package.json deps
- razorpay (only dep used exclusively by deleted code; no stripe dep installed)

## Decision: dashboard/layout.tsx & page.tsx
- layout.tsx: strip Sidebar/Topbar imports, inline minimal shell (AuthGuard + div wrapper)
- page.tsx: strip Dashboard import, replace with minimal redirect to /dashboard/goals

## NOT deleting (confirmed KEEP)
- accounts/ (OAuth callback target, "Coming soon" page per PRINCIPLES §3)
- useAgentAnalytics (agent telemetry, not dashboard analytics route)
- useSubscription references in wizard-chat.tsx → remove the import/usage, not the file
