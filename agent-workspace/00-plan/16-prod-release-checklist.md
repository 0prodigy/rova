# 16 — Production Release Checklist (Rova)

Last updated: 2026-04-25 (post T-P0 pivot, post Jobright UI surface ship).

This checklist is the gating document before promoting any Rova build to a
production environment. Treat every section as a hard pre-flight: do not
ship if any required item is unchecked.

Scope: the Next.js dashboard in `app/`, the Python agent runtime in
`rova-agent/`, the Supabase database, the LiteLLM proxy, and the Inngest
workflow trigger. Platform adapters (LinkedIn, Greenhouse, Lever, Workday,
ATS form-fill, etc.) are P5 accelerators and follow the capability doctrine
in ADR-031 — they are NOT on the required path.

---

## 1. Required environment variables

These must be set on every production environment. Names match
`/.env.example` and `app/.env.example`. A missing value here means a hard
fail at boot, not a soft warning.

### 1.1 Database (Supabase Postgres)

- `DATABASE_URL` — **must use the Supabase session-pooler URL**, not the
  direct 5432 endpoint. Format:
  `postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres`
  Direct connections exhaust IPv4 quota on Supabase free / small tiers and
  break Inngest + agent worker concurrency. Session-pooler is what we need
  for stateful pgvector queries; do NOT use the transaction-pooler URL on
  port 6543 (it disables prepared statements and breaks the LangGraph
  checkpointer in migration `025_langgraph_checkpointer.sql`).

### 1.2 Supabase auth + storage

- `NEXT_PUBLIC_SUPABASE_URL` — public project URL.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (a.k.a. `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`)
  — anon/publishable key, safe to ship to the browser.
- `SUPABASE_SERVICE_ROLE_KEY` — service-role secret. Server-only. Never
  expose. Used by `src/lib/supabase.ts → createServiceClient()` and the
  `/auth/callback` route to upsert `profiles` rows.

### 1.3 LLM provider

At least ONE of these must be set. The core-path invariant
(`CLAUDE.md` → "Core-path invariant") only requires one provider key.

- `ANTHROPIC_API_KEY` — recommended. Enables Claude Opus / Sonnet / Haiku
  via the LiteLLM proxy.
- `OPENAI_API_KEY` — optional fallback (GPT-4.1 / GPT-4.1-mini).

### 1.4 LiteLLM (sole LLM egress; ADR-024)

- `LITELLM_BASE_URL` — internal URL of the proxy (e.g.
  `http://litellm:4000` inside docker-compose, or the Modal endpoint in
  hosted prod).
- `LITELLM_MASTER_KEY` — **MUST be rotated** away from the
  `sk-rova-local-master` default before going live. Treat as a secret of
  the same class as `SUPABASE_SERVICE_ROLE_KEY`.

### 1.5 Inngest (durable workflow trigger; ADR-026)

- `INNGEST_BASE_URL` — Inngest server (`http://inngest-dev:8288` for
  docker-compose; the Inngest Cloud URL otherwise).
- `INNGEST_SIGNING_KEY` — required to verify webhook payloads.
- `INNGEST_EVENT_KEY` — required to send events. **Rotate** away from the
  `local-event-key` default.

### 1.6 Dev-only keys that MUST be unset in prod

- `NEXT_PUBLIC_DEV_USER_ID` — must be empty/unset. The dev-auth fallback
  in `app/src/lib/dev-auth.ts` is gated on `NODE_ENV !== "production"` so
  prod is safe by construction, but unsetting this variable is an extra
  belt-and-braces guard.
- Any `x-user-id` header injection at the edge — production must strip
  this header at the load balancer (the `updateSession` middleware
  honors `x-user-id` only when `NODE_ENV !== "production"`, but defense in
  depth is required).

---

## 2. Supabase migrations applied

All migrations from `supabase/migrations/` must be applied against the
target database in lexical order. The most recent additions on the
critical path are:

- `025_langgraph_checkpointer.sql` — LangGraph state persistence
  (ADR-020).
- `026_generic_engine_v2.sql` — generic goal engine.
- `030_copy_paste_cards.sql` (+ `030b_…columns.sql`) — copy/paste card
  store.
- `031_skill_library_status_scope.sql` — skill library RBAC.
- `032_agent_runs_params_column.sql` — agent run inputs.
- `033_jobright_tables.sql` — resume / matches / applications /
  networking / interview-prep / digest schemas backing the Jobright UI.

Verify before release:

```bash
# From the repo root, against the prod project:
supabase db diff --schema public --linked
# Expect: empty diff (no drift between migrations on disk and the DB).

supabase migration list --linked
# Expect: every local migration has a non-null "remote" timestamp.
```

---

## 3. Build commands (must pass clean)

All four must exit 0 with no warnings escalated to errors.

```bash
# Next.js dashboard
cd app && npm ci && npm run build && npm run lint

# Python agent runtime
cd rova-agent && uv sync && uv run pytest -q
```

Notes:
- `app/AGENTS.md` calls out that this Next.js fork has breaking changes —
  do not silence build warnings without reading
  `node_modules/next/dist/docs/`.
- `rova-agent` tests include LangGraph integration smoke; they require a
  reachable Postgres for the checkpointer and a reachable LiteLLM for any
  test marked `@pytest.mark.live`. CI should run the unit subset; the
  live-LLM subset is gated behind `RUN_LIVE_TESTS=1`.

---

## 4. End-to-end smoke test

Run on a fresh DB (post-migration) immediately after deploy. Owns the
go/no-go decision.

1. Sign up at `/login?intent=signup`. Expect: email magic-link delivered,
   click-through lands on `/auth/callback`, callback redirects to
   `/jobright`. Confirm middleware does NOT redirect to `/dashboard`
   (legacy pre-pivot UI).
2. Onboarding redirect: with no resume on file, `/jobright` should route
   the user to `/jobright/onboarding`.
3. Upload a resume PDF on the onboarding page. Expect: parse completes,
   profile row populated in `profiles`/resume tables, redirect to
   `/jobright/matches`.
4. Matches load: `/jobright/matches` renders ≥1 match for a seeded JD.
   Verify the network tab shows 200s on `/api/jobright/*` endpoints.
5. Submit an application: kanban-board action moves a match into the
   `applied` column AND fires an Inngest event. Verify in Inngest dashboard
   that the `application.submitted` workflow ran to completion.
6. Sign out, sign back in. Returning-user path: `/login` → `/jobright` →
   `/jobright/matches` (no onboarding bounce). This is the path the
   middleware enforces in `app/src/utils/supabase/middleware.ts`.

If any step regresses, roll back immediately.

---

## 5. Known broken / not-prod-ready surfaces

Audit at the time of writing (`grep TODO|FIXME app/src` returns no hits in
`src/`, but the list below tracks platform-level gaps surfaced in
`agent-workspace/PROGRESS.md` and ADRs):

- **`/dashboard/*` (legacy pre-pivot UI)** — still mounted but stale.
  Authenticated users are no longer routed there post-pivot; do not
  advertise these URLs externally. Plan: full removal in P2 UI rebuild.
- **Platform adapters (P5)** — LinkedIn, Greenhouse, Lever, Workday, ATS
  form-fill ship as accelerators, NOT required path. They depend on
  third-party credentials and rate-limit policies; treat as feature-flagged
  betas.
- **`x-user-id` middleware fallback** — gated on `NODE_ENV !==
  "production"` but must additionally be stripped at the edge LB. Document
  this in the deploy runbook.
- **`DEV_USER_ID` shared identity** in `app/src/lib/dev-auth.ts` — only
  active in dev (NODE_ENV check). The warning comment at the top of the
  file calls out the shared-row footgun for local devs.
- **OpenAI provider path** — the env example notes `OPENAI_API_KEY` is
  "not yet wired" in `app/.env.example`. Anthropic is the supported
  provider; OpenAI is fallback-on-paper only.
- **Pre-pivot archive** in `agent-workspace-archive-2026-04-25/` — read
  only. Do not ship anything that imports from it.

---

## 6. Health endpoints to monitor

Wire each into the production uptime checker (Statuspage, BetterStack,
etc.). Alert on any non-200 for >2 consecutive checks.

| Component | Endpoint | Expected |
|-----------|----------|----------|
| Next.js dashboard | `GET /api/health` | `200 {"ok": true}` |
| rova-agent FastAPI | `GET /health` | `200 {"status": "ok"}` |
| LiteLLM proxy | `GET /health/liveliness` | `200` |
| LiteLLM proxy (deep) | `GET /health` (auth'd) | `200`, all models green |
| Inngest dev/prod | `GET /health` | `200` |
| Supabase Postgres | `pg_isready` via session-pooler URL | exit 0 |
| Supabase REST | `GET <SUPABASE_URL>/rest/v1/` (anon key) | `200` |
| Langfuse (ADR-028) | `GET /api/public/health` | `200` |

For the dashboard, the `/api/health` route lives at
`app/src/app/api/health/route.ts`. Production should additionally scrape
Langfuse traces (ADR-028) for `error.rate > 1%` over a 5-minute window as
a leading indicator before health endpoints flip red.

---

## 7. Deployment topology

ASCII diagram of the prod stack. Components inside the dashed box live on
the same internal network; everything outside crosses an Envoy egress
allow-list (ADR-022).

```
                         ┌──────────────────────────┐
   end user (browser) ──▶│  CDN / TLS terminator    │
                         │  (Vercel edge or Caddy)  │
                         └────────────┬─────────────┘
                                      │ HTTPS
                                      ▼
   ┌───────────────────────────────────────────────────────────────────┐
   │                  PRIVATE NETWORK (docker-compose / k8s)           │
   │                                                                   │
   │   ┌──────────────────┐        ┌────────────────────────────┐      │
   │   │  Next.js (app/)  │ ─SSR─▶ │  Supabase Postgres + Auth  │      │
   │   │  /jobright, API  │        │  + Storage + pgvector      │      │
   │   │  /auth/callback  │ ◀─SQL─ │  (session-pooler :5432)    │      │
   │   └────────┬─────────┘        └────────────┬───────────────┘      │
   │            │                                │                     │
   │   POST /api/inngest                         │                     │
   │            │                                │                     │
   │            ▼                                ▼                     │
   │   ┌──────────────────┐        ┌────────────────────────────┐      │
   │   │  Inngest (OSS)   │ ─jobs▶ │   rova-agent (FastAPI +    │      │
   │   │  durable workflow│        │   LangGraph runtime,       │      │
   │   │  trigger ADR-026 │ ◀─ack─ │   checkpointer in PG)      │      │
   │   └──────────────────┘        └────────────┬───────────────┘      │
   │                                            │                     │
   │                                            │ all LLM egress      │
   │                                            ▼                     │
   │                              ┌────────────────────────────┐      │
   │                              │   LiteLLM proxy (ADR-024)  │      │
   │                              │   sole LLM egress point    │      │
   │                              └────────────┬───────────────┘      │
   │                                            │                     │
   │   ┌──────────────────┐                     │                     │
   │   │  Langfuse v3     │ ◀─traces, spans─────┘                     │
   │   │  (ADR-028)       │                                           │
   │   └──────────────────┘                                           │
   │                                                                   │
   │     Egress allow-list (Envoy, ADR-022): api.anthropic.com,        │
   │     api.openai.com, *.supabase.co, *.inngest.com, *.langfuse.com  │
   └───────────────────────────────────────────────────────────────────┘
                                            │
                                            ▼
                           ┌────────────────────────────┐
                           │  External LLM APIs         │
                           │  (Anthropic / OpenAI)      │
                           └────────────────────────────┘
```

Key invariants:
- The Next.js app NEVER calls Anthropic / OpenAI directly. All LLM calls
  flow through LiteLLM (ADR-024). Egress from any other container to
  `api.anthropic.com` is blocked at Envoy.
- `rova-agent` writes LangGraph checkpoints into Supabase Postgres via the
  session-pooler URL (ADR-020 + migration `025`). A direct 5432 connection
  is forbidden in prod — it breaks pooling and exhausts IPv4.
- Inngest is the ONLY scheduler. Long-running goals MUST be enqueued via
  `POST /api/inngest`; ad-hoc background tasks in Next.js route handlers
  are forbidden in prod (no durable retry semantics).

---

## 8. Pre-flight sign-off

A release manager must confirm, in writing, that all sections above pass
before flipping the production DNS record. The sign-off goes in
`agent-workspace/PROGRESS.md` with timestamp, git SHA, and migration
range.
