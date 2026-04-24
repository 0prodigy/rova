# Brief 31 — Observability UI · Implementation Log

**Date**: 2026-04-18  
**Implementer**: Implementer-31 (retry)

## Files created / modified

### New API routes
- `app/src/app/api/agent/observations/route.ts` — GET, auth via `getAuthUser`, queries `agent_observations`, params: run_id, goal_id, limit (default 25)
- `app/src/app/api/agent/runs/route.ts` — GET list from `agent_runs`, limit 20
- `app/src/app/api/agent/runs/[id]/route.ts` — GET single run + observation_count, Next.js 16 async params
- `app/src/app/api/agent/usage/route.ts` — GET aggregates from `usage_events`, last 30d
- `app/src/app/api/agent/analytics/route.ts` — GET KPIs; sources from `agent_observations.outcome.metrics` jsonb

### New client hooks
- `app/src/hooks/useAgentObservations.ts` — polls every 5s in prod; returns MOCK.log shaped in preview
- `app/src/hooks/useAgentRuns.ts` — exports `useAgentRuns()` (list) and `useAgentRun(id)` (detail)
- `app/src/hooks/useAgentUsage.ts` — fetches `/api/agent/usage`; mock generates 30d of synthetic daily data
- `app/src/hooks/useAgentAnalytics.ts` — fetches `/api/agent/analytics`; mock derives from MOCK.metrics + MOCK.accuracy

### Component refactors (surgical props additions)
- `app/src/components/handoff/Dashboard.tsx` — added `DashboardProps` interface with `observations`, `approvals`, `guidance`, `target` optional props; falls back to MOCK when absent
- `app/src/components/handoff/Analytics.tsx` — added `AnalyticsProps` with `analytics` optional prop + `kpiLabel()` helper; falls back to MOCK.metrics when absent
- `app/src/components/handoff/Secondary.tsx` — added `SecondaryProps` with `runs` optional prop to `Memory` component (QueueView skipped, owned by brief 32); renders run-history strip when runs provided

### Page updates
- `app/src/app/dashboard/page.tsx` — prod mode: `ProdDashboard` fetches observations + analytics via hooks, passes as props; preview: `<Dashboard />` with no props
- `app/src/app/dashboard/analytics/page.tsx` — same pattern; `ProdAnalytics` wraps `<Analytics analytics={data} />`
- `app/src/app/dashboard/agent/runs/page.tsx` — full `RunsTable` component with status pills, cost, token columns, link to detail page; uses `useAgentRuns()`
- `app/src/app/dashboard/agent/runs/[id]/page.tsx` — three-panel: header + meta strip + observation trace table; auto-refreshes every 5s; uses `use(params)` for Next.js 16 async params
- `app/src/app/dashboard/agent/usage/page.tsx` — totals strip + bar chart + per-day table; uses `useAgentUsage()`

## KPIs returning `unavailable_reason`

All analytics KPIs fall back to `{ unavailable_reason: "needs platform analytics provider" }` when:
- No `outcome` rows with a `metrics` key exist in `agent_observations`
- Specific fields (dwell_s, accuracy) have no data points even if other metrics exist

The fields and their conditions:
- `saves` — unavailable if no outcome.metrics.saves recorded
- `dwell_s` — unavailable if no outcome.metrics.dwell_s observations exist
- `new_followers` — unavailable if no outcome.metrics.new_followers recorded
- `reach` — unavailable if no outcome.metrics.reach recorded
- `accuracy` — unavailable if no outcome.metrics.prediction_correct boolean fields recorded

## Hooks not verified live (no DB)
All hooks — `useAgentObservations`, `useAgentRuns`, `useAgentRun`, `useAgentUsage`, `useAgentAnalytics` — cannot be verified against a live DB in this environment. Preview-mode paths exercise MOCK data and are the testable path pre-seeding.

## Tables assumed to exist
- `agent_observations` (columns: id, run_id, goal_id, user_id, kind, node_id, thought, action, outcome, tokens_used, cost_usd, confidence, platform, created_at)
- `agent_runs` (columns: id, goal_id, user_id, status, started_at, ended_at, tokens_used, cost_usd, error_message, created_at)
- `usage_events` (columns: id, user_id, tokens_used, cost_usd, created_at)
