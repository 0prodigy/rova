# Brief 20 — Python Service Foundation (FastAPI + Modal + OTel + Langfuse + Agno + Inngest durability)

## Model + thinking level
Sonnet, extended thinking for Modal deploy spec.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/10-architecture.md` §3, §7
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/11-agent-runtime.md` §9 (Agno storage config)
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/15-observability.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/001-agent-framework.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/002-durability-layer.md`
- **Required:** `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/agno-production-patterns-2026.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/modal-fastapi-deploy.md`

## OSS inspiration
- `wassim249/fastapi-langgraph-agent-production-ready-template` — FastAPI boot pattern, health checks, HMAC service-token (swap LangGraph imports for Agno).
- `langchain-ai/social-media-agent` — repo structure for prompts + agents.
- `langfuse/langfuse-python` — `openlit.init(tracer=langfuse._otel_tracer)` pattern (research §8).
- Agno cookbook `cookbook/06_storage/postgres` — storage wiring.

## Scope
1. Create `rova-agent/` project with `pyproject.toml` (Python 3.12). Deps:
   `fastapi, uvicorn, agno, openlit, langfuse, pydantic≥2, httpx, structlog, opentelemetry-sdk, opentelemetry-instrumentation-fastapi, opentelemetry-instrumentation-httpx, opentelemetry-instrumentation-asyncpg, asyncpg, supabase, inngest, tavily-python, firecrawl-py, google-generativeai, psycopg[binary]`.
   **Do NOT** add `langgraph` or `langgraph-checkpoint-postgres` — Agno is the primary framework (ADR-001). LangGraph is reserved as an escape hatch and added only when a future ADR invokes it.
2. `src/rova_agent/main.py` — FastAPI app factory. Routes: `GET /health`, `GET /adapters/capabilities` (stub until brief 21), `POST /runs` (skeleton; briefs 24/25 extend).
3. `src/rova_agent/settings.py` — pydantic-settings covering all env vars (`SUPABASE_DB_URL`, `LANGFUSE_*`, `GEMINI_API_KEY`, `INNGEST_*`, `ROVA_AGENT_SERVICE_TOKEN`, etc.).
4. `src/rova_agent/storage.py` — Agno storage singletons:
   ```python
   agent_storage = PostgresStorage(
     table_name="agno_agent_sessions", schema="agno_sessions",
     db_url=settings.SUPABASE_DB_URL, mode="agent",
     auto_upgrade_schema=False)
   team_storage  = PostgresStorage(
     table_name="agno_team_sessions", schema="agno_sessions",
     db_url=settings.SUPABASE_DB_URL, mode="team",
     auto_upgrade_schema=False)
   ```
   Health check pings storage by attempting a cheap read.
5. `src/rova_agent/observability/__init__.py`:
   - `init_otel()` — OTLP HTTP exporter; instruments FastAPI, httpx, asyncpg.
   - `init_langfuse()` — `openlit.init(tracer=langfuse._otel_tracer, disable_batch=False)` (research §8). Handle uvloop incompatibility by launching uvicorn with `loop="asyncio"` in `modal_app.py`.
   - `cost_meter` module.
   - PII scrub helper.
6. `src/rova_agent/security.py` — HMAC-SHA256 middleware using `ROVA_AGENT_SERVICE_TOKEN`.
7. `modal_app.py` — `@app.function(keep_warm=1, timeout=3600)` + `@asgi_app()`; uvicorn `loop="asyncio"`.
8. No checkpointer bootstrap needed — Agno session state handled by `PostgresStorage` instances above. Inngest mounts separately in brief 27.
9. Structured logging via structlog with trace id from OTel context.
10. Dockerfile + deploy instructions in `rova-agent/README.md`.

## Out of scope
- Tool implementations (brief 22).
- Adapter registry wiring beyond stub (brief 21).
- Team / Agent definitions (briefs 24, 25).
- Inngest durable functions (brief 27).

## Files to create/modify
- NEW `rova-agent/pyproject.toml`
- NEW `rova-agent/modal_app.py`
- NEW `rova-agent/Dockerfile`
- NEW `rova-agent/README.md`
- NEW `rova-agent/src/rova_agent/__init__.py`
- NEW `rova-agent/src/rova_agent/main.py`
- NEW `rova-agent/src/rova_agent/settings.py`
- NEW `rova-agent/src/rova_agent/storage.py`
- NEW `rova-agent/src/rova_agent/security.py`
- NEW `rova-agent/src/rova_agent/observability/__init__.py`
- NEW `rova-agent/src/rova_agent/observability/cost_meter.py`
- NEW `rova-agent/src/rova_agent/observability/pii.py`
- NEW `rova-agent/src/rova_agent/routes/health.py`
- NEW `rova-agent/src/rova_agent/routes/runs.py` (skeleton)
- NEW `rova-agent/src/rova_agent/routes/adapters.py` (skeleton)
- NEW `rova-agent/tests/test_health.py`
- NEW `rova-agent/tests/test_security.py`
- NEW `rova-agent/tests/test_storage.py`

## Contract
- `GET /health` → `{status:"ok", git_sha, agno_storage:"ok|degraded"}`.
- All other routes require `X-Rova-Signature: sha256=<hex>` over body + timestamp; reject >60s skew.
- OTel trace attributes on every span: `rova.service=agent`, `rova.user_id`, `rova.run_id` (when known).
- Langfuse singleton initialised via `openlit.init(tracer=langfuse._otel_tracer)` — one shared OTel tracer powers both Grafana and Langfuse.

## Definition of done
- [ ] `modal deploy` succeeds; `/health` returns 200 with `agno_storage=ok`.
- [ ] Langfuse shows a boot-time heartbeat trace.
- [ ] Grafana receives OTel spans from `/health`.
- [ ] HMAC auth blocks unsigned requests.
- [ ] Agno storage reads/writes a dummy session id without errors.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/20-python-service-foundation/log.md`
