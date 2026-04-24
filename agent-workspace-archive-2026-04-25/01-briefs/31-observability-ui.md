# Brief 31 — Observability UI (Agent runs, Observation log, Usage dashboard)

## Model + thinking level
Sonnet.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/13-frontend-plan.md` §5, §8
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/15-observability.md` §5
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/12-data-model.md` (tables)

## OSS inspiration
- `langfuse/langfuse-ui` observation list layout — take table/card ideas (not code).
- `vercel/ai-chatbot` streaming UI — pattern for live-appending rows.

## Scope
1. `/dashboard/agent/runs/page.tsx` — list `agent_runs` with status, goal, cost, last activity, links.
2. `/dashboard/agent/runs/[id]/page.tsx` — three-panel layout:
   - Header: run metadata + status pill + "Pause"/"Resume" action (calls Next.js API that publishes Inngest event).
   - Main: virtualised observation list (newest first). Each row: thought / action / outcome, node, cost/tokens, expand-to-json.
   - Sidebar: guardrail events, approval queue items created by this run, links to Langfuse + Grafana traces (env-gated).
   - Filters: node_id, date range, full-text search on thought (uses tsvector index).
3. `/dashboard/agent/usage/page.tsx` — charts (Recharts or existing):
   - Month-to-date $ + tokens + search/scrape counts.
   - Bar chart by category.
   - Per-run table for last 30 days.
4. Realtime: Supabase Realtime channel on `agent_observations` filtered by `run_id`. Append to top of list.
5. API routes:
   - `GET /api/agent/runs` list
   - `GET /api/agent/runs/[id]`
   - `GET /api/agent/runs/[id]/observations?cursor=...`
   - `POST /api/agent/runs/[id]/pause` / `/resume`
   - `GET /api/agent/usage?period=month`

## Out of scope
- Approval queue UI (brief 32).
- Goal wizard (brief 33).
- Server-side chart SSR — client hydration ok.

## Files to create/modify
- MOD `/dashboard/agent/runs/page.tsx`
- MOD `/dashboard/agent/runs/[id]/page.tsx`
- MOD `/dashboard/agent/usage/page.tsx`
- NEW `app/src/app/api/agent/runs/route.ts`
- NEW `app/src/app/api/agent/runs/[id]/route.ts`
- NEW `app/src/app/api/agent/runs/[id]/observations/route.ts`
- NEW `app/src/app/api/agent/runs/[id]/pause/route.ts`
- NEW `app/src/app/api/agent/runs/[id]/resume/route.ts`
- NEW `app/src/app/api/agent/usage/route.ts`
- NEW `app/src/app/dashboard/components/observation-row.tsx`
- NEW `app/src/hooks/useAgentRuns.ts`
- NEW `app/src/hooks/useObservations.ts`
- NEW `app/src/hooks/useUsage.ts`

## Contract
- All API routes require auth; return only rows matching `user_id`.
- Paginated endpoints return `{items, nextCursor}` cursor-based on `created_at`.
- Pause/resume endpoints emit Inngest event; optimistic UI update.

## Definition of done
- [ ] Seeded observations render with search + filter working.
- [ ] Realtime append works (test with two browsers).
- [ ] Usage totals match SQL aggregate.
- [ ] Pause toggles `agent_runs.status`.
- [ ] E2E test clicks a run, verifies observations render.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/31-observability-ui/log.md`
