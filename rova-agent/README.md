# rova-agent

> **Pre-pivot document.** This describes the original Agno + Modal architecture from before
> the pivot recorded in the root `README.md` / `NORTH-STAR.md`. The runtime now used is
> FastAPI + LangGraph, deployed via `docker-compose.yml`, not Modal. Kept for history; see the
> root `README.md` and `DEPLOY.md` for the current setup.

Rova AI agent runtime: FastAPI + [Agno](https://github.com/agno-agi/agno) + [Inngest](https://www.inngest.com) + [Modal](https://modal.com).

## Architecture

- **FastAPI** — HTTP shell; all routes except `/health` require HMAC-SHA256 auth
- **Agno** — agent framework (ADR-001); `PostgresStorage` on Supabase for session state
- **Inngest** — primary durability layer (ADR-002); each state transition is one Inngest step
- **Modal** — serverless host (ADR-003); `keep_warm=0` for dev, `1` for prod
- **Langfuse + OpenLIT** — LLM observability (ADR-004); every `agent.run()` = one Langfuse trace
- **OTel** — FastAPI/HTTPX/asyncpg spans exported to Grafana Cloud via OTLP HTTP

## Local development

### Prerequisites

- Python 3.12
- `modal` CLI: `pip install modal && modal token new`
- Inngest CLI: `npx inngest-cli@latest dev`

### Setup

```bash
cd rova-agent
cp .env.example .env
# Fill in .env with your real keys
pip install -e ".[dev]"
```

### Run locally (without Modal)

```bash
# Uses loop=asyncio to avoid Langfuse/uvloop incompatibility
uvicorn rova_agent.main:app --reload --loop asyncio --port 8000
```

### Run with Modal (dev — live-reload, temp URL)

```bash
modal serve modal_app.py
```

### Run Inngest dev server (required for durable workflows)

```bash
# Terminal 1
INNGEST_DEV=1 uvicorn rova_agent.main:app --reload --loop asyncio

# Terminal 2
npx inngest-cli@latest dev
# Opens http://localhost:8288
```

## Deploy to Modal (production)

```bash
# Create Modal secret (one-time)
modal secret create rova-agent-secrets \
  SUPABASE_DB_URL="postgresql://..." \
  SUPABASE_URL="https://..." \
  SUPABASE_SERVICE_ROLE_KEY="..." \
  LANGFUSE_PUBLIC_KEY="..." \
  LANGFUSE_SECRET_KEY="..." \
  LANGFUSE_HOST="https://cloud.langfuse.com" \
  OTEL_EXPORTER_OTLP_ENDPOINT="..." \
  OTEL_EXPORTER_OTLP_HEADERS="Authorization=Basic ..." \
  INNGEST_SIGNING_KEY="..." \
  INNGEST_EVENT_KEY="..." \
  GEMINI_API_KEY="..." \
  ROVA_AGENT_SERVICE_TOKEN="..."

# Deploy
modal deploy modal_app.py

# View logs
modal logs rova-agent
```

## Tests

```bash
# Unit + E2E (no live DB needed)
pytest -q

# With live DB round-trip (requires running Postgres)
RUN_DB_TESTS=1 INTEGRATION_DB_URL="postgresql://postgres:pass@localhost:5432/rova_test" pytest -q
```

## Database migrations

Agno storage tables are created by `infra/supabase/migrations/014_agno_storage.sql`.
Run all migrations in order via the Supabase SQL editor or `supabase db push`.

`auto_upgrade_schema=False` is set on all `PostgresStorage` instances — migrations
own DDL. This avoids the known team-session bug
([agno#2548](https://github.com/agno-agi/agno/issues/2548)).

## Environment variables

See `.env.example` for full documentation. All vars must be present in the
Modal secret `rova-agent-secrets` for production deploys.

**Critical**: `SUPABASE_DB_URL` must use the **direct** Postgres port (5432),
not the pgbouncer pooler. Agno's storage uses advisory locks incompatible with
connection pooling via pgbouncer.

## Security

All routes except `/health`, `/api/inngest/*`, and `/docs` require:
```
X-Rova-Signature: sha256=<hmac_sha256(ROVA_AGENT_SERVICE_TOKEN, "{timestamp}.{body}")>
X-Rova-Timestamp: <unix_epoch>
```

Requests with timestamp skew > 60 seconds are rejected (replay protection).

## Observability

- **Grafana Cloud**: OTel spans for all HTTP, DB, and HTTPX calls via OTLP HTTP export
- **Langfuse**: every `agent.run()` produces a trace via `openlit` bridge
- **Inngest dashboard**: durable step timeline at https://app.inngest.com
- **Structlog**: JSON-structured logs to stdout (captured by Modal)

## Extending

| Task | File |
|------|------|
| Add platform adapters | `src/rova_agent/adapters/` (brief 21) |
| Add agent tools | `src/rova_agent/tools/` (brief 22) |
| Add agent prompts | `src/rova_agent/prompts/` (brief 23) |
| Add F-07 team | `src/rova_agent/agents/` (brief 24) |
| Add F-08 team | `src/rova_agent/agents/` (brief 25) |
| Add memory layer | `src/rova_agent/memory/` (brief 26) |
| Add Inngest durable fns | `src/rova_agent/workflows/` (brief 27) |
| Add guardrails | `src/rova_agent/guardrails/` (brief 28) |
