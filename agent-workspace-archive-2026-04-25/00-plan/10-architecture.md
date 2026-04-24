# Rova — System Architecture (v1)

Status: LOCKED for Wave 1. Changes require an ADR.

## 1. System diagram

```
+-------------------------------------------------------------------------+
|                              User (browser)                             |
+---------------------------+---------------------------------------------+
                            |
                            v  HTTPS
+-------------------------------------------------------------------------+
|  Next.js 16.2 app (Vercel)  — apex domain: rova.app (primary),          |
|                                zernio.com (legacy alias)                |
|  - App router, RSC + route handlers                                     |
|  - Supabase auth (SSR + browser), RLS on all tables                     |
|  - Razorpay + Stripe client widgets                                     |
|  - Dashboard: accounts, goals, approval queue, observation log, usage   |
|  - Calls Python agent via signed internal HTTP (service token)          |
+------+---------------+----------------------------+---------------------+
       |               |                            |
       | Supabase      | Zernio REST                | Python Agent
       | (PgREST +     | (per-user API key)         | (internal)
       |  pgvector)    |                            |
       v               v                            v
+---------------+  +----------------+  +---------------------------------+
|   Supabase    |  |  Zernio API    |  |  rova-agent  (FastAPI, Modal)   |
|   Postgres    |  |  v1            |  |  - Agno workflows (F-07,   |
|   +  Auth     |  |  (14 platforms)|  |    F-08)                        |
|   +  pgvector |  |                |  |  - Postgres checkpointer        |
|   +  Storage  |  |                |  |  - Tools: zernio, tavily,       |
+-------+-------+  +----------------+  |    firecrawl, memory, approval  |
        ^                              |  - Guardrails: toxicity +       |
        |                              |    brand-safety classifier      |
        |                              |  - OTel + Langfuse instrumented |
        |                              +----------------+----------------+
        |                                               |
        |           +------------------+                |
        |           |  Inngest Cloud   |<---------------+  durable jobs /
        |           |  (event bus,     |                   schedules /
        |           |   cron, retries) |                   fan-out
        |           +--------+---------+
        |                    |
        |                    v
        |           +------------------+
        |           |  rova-agent jobs |
        |           |  (same FastAPI   |
        |           |   process on     |
        |           |   Modal)         |
        |           +------------------+
        |
        |                          Observability plane
        |                          ------------------
        |  OTel traces ----------> Grafana Cloud (free tier) / SigNoz
        |  LLM traces  ----------> Langfuse cloud (free tier)
        |  Logs        ----------> Grafana Loki (free tier)
        |
        +------ Supabase read by dashboard for:
                agent_runs, agent_observations, approval_queue,
                usage_events, guardrail_events, agent_memory_*
```

## 2. Components

| Component | Tech | Host | Role |
|-----------|------|------|------|
| Web app | Next.js 16.2 / React 19 / TS | Vercel | UI + thin API (Razorpay/Stripe webhooks, Zernio OAuth callback, agent trigger) |
| Agent runtime | Python 3.12, FastAPI, LangGraph 1.1, Pydantic 2 | Modal.com | Long-running goal loops F-07 & F-08, tool-calling |
| Orchestration | Inngest Cloud (free) | SaaS | Durable cron, fan-out, retries, webhooks |
| Checkpointer | `langgraph-checkpoint-postgres` | Supabase PG | State persistence per thread |
| DB + Auth | Supabase (Postgres 16 + pgvector + Auth) | Supabase | Single source of truth; RLS on everything |
| Social API | Zernio REST v1 | SaaS (partner) | All platform I/O — per-user API key in `profiles.zernio_api_key` |
| LLM primary | Gemini 2.0 Flash via direct REST | Google | Generation + classification (cheap + free-tier) |
| LLM routing | OpenRouter | SaaS | Fallback, future model flexibility |
| LLM obs | Langfuse Cloud (free 50k obs) | SaaS | LLM trace/score, prompt versioning |
| App tracing | OpenTelemetry SDK | self-instrumented | HTTP + DB spans |
| Metrics/logs | Grafana Cloud free | SaaS | Dashboards, alerts |
| Search | Tavily (free) | SaaS | Recruiter/brand discovery |
| Scrape | Firecrawl (free) | SaaS | Profile/page enrichment |
| Payments IN | Razorpay | SaaS | INR subscriptions (live) |
| Payments US/EU | Stripe Checkout | SaaS | USD subscriptions (env-gated, code ready) |
| Geo | Vercel edge `x-vercel-ip-country` | edge | Route to Razorpay (IN) vs Stripe (non-IN) |

## 3. Repo layout

```
social-agent/
  app/                            # existing Next.js -> rebrand Rova
    src/app/...                   # pages + API routes
    src/lib/rova-agent-client.ts  # NEW: signed HTTP client -> Python service
  rova-agent/                     # NEW Python service
    pyproject.toml
    modal_app.py                  # Modal entry
    src/rova_agent/
      main.py                     # FastAPI app
      settings.py                 # env/config
      observability/              # otel + langfuse wiring, cost middleware
      adapters/
        base.py                   # PlatformAdapter ABC + capability flags
        linkedin.py               # LIVE
        instagram.py              # LIVE
        registry.py               # maps platform enum -> adapter + capability
      tools/
        zernio.py                 # post, dm, comment, follow, analytics
        search.py                 # tavily + firecrawl
        memory.py                 # pgvector read/write
        approval.py               # enqueue approval items
        guardrails.py             # toxicity + brand-safety chain
      agents/
        state.py                  # shared AgentState model
        graph_f07.py              # LangGraph F-07 interview loop
        graph_f08.py              # LangGraph F-08 IG collab loop
      prompts/
        goals/
          f07_linkedin_interview.md
          f08_instagram_collab.md
        system/
          terse_agent.md
          guardrail_toxicity.md
          guardrail_brand_safety.md
        registry.py               # load-by-id + version pin
      memory/
        schema.py
        store.py                  # short + long + outcome memory
      workflows/
        inngest_app.py            # inngest entry + durable fns
        schedules.py
      guardrails/
        toxicity.py
        brand_safety.py
      billing/                    # thin readers (Next.js owns webhooks)
      routes/
        runs.py                   # POST /runs, GET /runs/:id
        health.py
        webhooks_inngest.py
  infra/
    supabase/migrations/          # numbered SQL migrations
    modal/                        # modal.com deploy configs
    grafana/                      # dashboard JSON
  agent-workspace/                # planner + implementer files
```

## 4. Data flow — F-07 "Interview calls via LinkedIn"

```
User clicks "Start goal: LinkedIn interviews"
  -> Next.js POST /api/agent/runs { goal: "f07", params }
  -> rova-agent POST /runs (service token)
  -> creates agent_runs row (status=running)
  -> emits inngest event "rova/run.started"
Inngest durable fn:
  -> loads LangGraph for F-07 with Postgres checkpointer keyed by run_id
  -> graph advances node-by-node; each node:
       1. reads state
       2. writes thought (short sentence)
       3. selects tool (typed)
       4. guardrails check (if outbound content)
       5. calls tool (Zernio / Tavily / Firecrawl / LLM)
       6. writes agent_observations row (thought/action/outcome) in same txn as side effect
       7. emits OTel span; LLM calls emit Langfuse trace
       8. writes usage_events row (tokens, USD, platform calls)
       9. commits checkpoint
  -> drafts enter approval_queue rows unless user has auto-approve for action type
  -> on sending: adapter calls Zernio; platform_post_id + outcome stored
  -> on completion: writes agent_memory_long rows (outcomes, learned priors)
  -> inngest schedules next tick (warm-up tomorrow, follow-up day 4/8/14)
```

## 5. Data flow — F-08 "Instagram brand collab"

Same skeleton; adapter swaps to Instagram. No deeplink leg (IG DM via Zernio supported). Pre-outreach engagement (like+comment on brand post) replaces LinkedIn warm-up.

## 6. Deployment topology

- **Vercel** — Next.js, edge geo routing, webhook endpoints for Razorpay + Stripe + Zernio OAuth callback.
- **Modal.com** — rova-agent FastAPI (single app, multiple function endpoints: `run`, `inngest_webhook`, cron tick). Horizontal auto-scale, warm pool = 1.
- **Supabase** — Postgres with pgvector + checkpoint tables + RLS.
- **Inngest Cloud** — free tier, 50k step-runs/month.
- **Langfuse Cloud** — free tier.
- **Grafana Cloud** — free tier.

## 7. Environment variable inventory

### Next.js (`app/.env.local`)
```
NEXT_PUBLIC_APP_URL=https://rova.app
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
GEMINI_API_KEY=
RAZORPAY_KEY_ID=REDACTED_RAZORPAY_KEY_ID
RAZORPAY_KEY_SECRET=REDACTED_RAZORPAY_KEY_SECRET
NEXT_PUBLIC_RAZORPAY_KEY_ID=REDACTED_RAZORPAY_KEY_ID
RAZORPAY_WEBHOOK_SECRET=
STRIPE_SECRET_KEY=                 # env-gated; absent -> card shows "USD coming"
STRIPE_WEBHOOK_SECRET=
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=
ROVA_AGENT_URL=https://rova-agent--main.modal.run
ROVA_AGENT_SERVICE_TOKEN=          # shared secret, HMAC sign requests
OTEL_EXPORTER_OTLP_ENDPOINT=
OTEL_EXPORTER_OTLP_HEADERS=
```

### rova-agent (`rova-agent/.env` + Modal secrets)
```
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
SUPABASE_DB_URL=                   # for LangGraph pg checkpointer (direct pg://)
ROVA_AGENT_SERVICE_TOKEN=          # must match Next.js
GEMINI_API_KEY=
OPENROUTER_API_KEY=
LANGFUSE_PUBLIC_KEY=
LANGFUSE_SECRET_KEY=
LANGFUSE_HOST=https://cloud.langfuse.com
OTEL_EXPORTER_OTLP_ENDPOINT=
OTEL_EXPORTER_OTLP_HEADERS=
INNGEST_EVENT_KEY=
INNGEST_SIGNING_KEY=
TAVILY_API_KEY=
FIRECRAWL_API_KEY=
RUN_COST_CAP_USD=1.00              # per-run hard cap
```

Per-user secrets live in DB (never env): `profiles.zernio_api_key` (AES encrypted at app layer; RLS protects row).

## 8. Security + isolation

- All DB access from rova-agent uses service role key and explicitly filters by `user_id`.
- Every tool call accepts `user_id` and asserts it against `AgentState.user_id`.
- RLS is the second line of defense (policies enforce `auth.uid() = user_id`).
- Zernio API key decrypted in-memory only; never logged.
- Next.js -> rova-agent requests signed HMAC-SHA256 with `ROVA_AGENT_SERVICE_TOKEN`.

## 9. Failure & resumability

- LangGraph checkpoints every node edge -> resume from last committed node.
- Inngest retries durable fn with exponential backoff.
- External side-effects are idempotent: every outbound action carries `idempotency_key = run_id:node_id:attempt` passed into Zernio `X-Idempotency-Key` header (Zernio honors it; verified in sdk.gen.ts).
- `agent_observations` is append-only; a resumed node checks `(run_id, node_id, attempt_at_or_after)` before side-effecting.

## 10. Cost envelope per run (budget)

| Goal | LLM | Search | Platform | Total cap |
|------|-----|--------|----------|-----------|
| F-07 per tick | $0.05 | $0.02 | free (Zernio quota) | **$1.00** |
| F-08 per tick | $0.04 | $0.02 | free | **$1.00** |

Enforced by `tools.cost_meter`: exceeding cap pauses run, writes guardrail_event, notifies UI.
