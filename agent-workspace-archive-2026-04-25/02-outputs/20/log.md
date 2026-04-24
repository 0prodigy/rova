# Brief 20 — Python Service Foundation: Progress Log

## Status: COMPLETE (2026-04-18)

## Files created

| File | Purpose |
|------|---------|
| `rova-agent/pyproject.toml` | Pinned deps; Python 3.12; hatchling build; ruff+pyright+pytest config |
| `rova-agent/src/rova_agent/__init__.py` | Package init |
| `rova-agent/src/rova_agent/settings.py` | pydantic-settings; all required env vars; fast-fail validators; pooler URL rejection |
| `rova-agent/src/rova_agent/main.py` | FastAPI app factory; lifespan (OTel→Langfuse→DB pool→Agno storage→Inngest); HMAC middleware; all routers |
| `rova-agent/src/rova_agent/observability/__init__.py` | `boot_observability()` — init_otel then init_langfuse |
| `rova-agent/src/rova_agent/observability/otel.py` | TracerProvider; OTLP HTTP; FastAPI+HTTPX+asyncpg instrumentation; span name conventions per ADR-009 |
| `rova-agent/src/rova_agent/observability/langfuse_client.py` | Langfuse singleton; openlit bridge (`openlit.init(tracer=langfuse._otel_tracer)`); boot heartbeat trace |
| `rova-agent/src/rova_agent/observability/cost.py` | `estimate_cost_usd`; `record_usage` (asyncpg insert to usage_events); `RunCostMeter` with `CostBudgetExceeded` |
| `rova-agent/src/rova_agent/observability/pii.py` | PII scrubber (email regex, sensitive key redaction) for span attrs/logs |
| `rova-agent/src/rova_agent/db.py` | asyncpg pool (direct PG port 5432); pgvector codec registration; `ping()` |
| `rova-agent/src/rova_agent/agno_runtime.py` | `PostgresStorage` singletons (agent+team); `auto_upgrade_schema=False`; `AdapterRegistry` + `PlatformAdapter` Protocol declarations for brief 21 |
| `rova-agent/src/rova_agent/security.py` | `HMACAuthMiddleware`; `sign_request` helper; 60s skew rejection; public route allowlist |
| `rova-agent/src/rova_agent/routes/health.py` | `GET /health` → `{status, git_sha, agno_storage, db}` |
| `rova-agent/src/rova_agent/routes/runs.py` | `POST /runs` (202) + `GET /runs/{run_id}` skeleton; typed boundary for briefs 24/25 |
| `rova-agent/src/rova_agent/routes/adapters.py` | `GET /adapters/capabilities` stub; reads AdapterRegistry when brief 21 lands |
| `rova-agent/modal_app.py` | `modal.App("rova-agent")`; `@asgi_app()`; `keep_warm=0`; secrets binding; `loop="asyncio"` note |
| `rova-agent/Dockerfile` | Fly.io fallback; `uvicorn --loop asyncio` |
| `rova-agent/README.md` | Dev, deploy, test, migration, security, env var docs |
| `rova-agent/.env.example` | All required env vars with comments |
| `rova-agent/tests/__init__.py` | Test package |
| `rova-agent/tests/conftest.py` | Test env var injection; `lru_cache` clearing |
| `rova-agent/tests/test_health_e2e.py` | 5 tests: health 200, OTel span, Langfuse heartbeat, unsigned→401, signed→202 |
| `rova-agent/tests/test_db_roundtrip.py` | DB skipped without `RUN_DB_TESTS`; cost estimation unit tests always run |
| `rova-agent/tests/test_security.py` | HMAC helpers, PII scrubber, settings fast-fail, pooler URL rejection |
| `.github/workflows/rova-agent-ci.yml` | lint (ruff+pyright) + unit tests + DB integration job (main branch only) |

## Key decisions implemented

- `auto_upgrade_schema=False` on all PostgresStorage instances (ADR-001 / research §3.3 / issue #2548)
- `SUPABASE_DB_URL` validated to reject pooler URLs at boot (asyncpg advisory locks)
- `openlit.init(tracer=langfuse._otel_tracer)` bridges Agno LLM calls into Langfuse (research §8)
- `loop="asyncio"` documented for uvicorn to avoid Langfuse/uvloop incompatibility (research §9)
- `AdapterRegistry` and `PlatformAdapter` Protocol declared in `agno_runtime.py` (brief 21 import target, no circular deps)
- Module-level `app = create_app()` guarded with `if "pytest" not in sys.modules`
- `_mount_inngest` catches all exceptions — Inngest mount failure is non-fatal (graceful degradation)
- Cost tracking writes to `usage_events` with try/except — never crashes on tracking failure

## Pinned dep versions

| Package | Version |
|---------|---------|
| fastapi | 0.115.6 |
| uvicorn[standard] | 0.32.1 |
| pydantic | >=2.9.2 |
| pydantic-settings | >=2.6.1 |
| agno | 1.2.6 |
| google-generativeai | 0.8.3 |
| openai | 1.57.4 |
| langfuse | 2.60.0 |
| openlit | 1.33.7 |
| opentelemetry-sdk | 1.29.0 |
| opentelemetry-instrumentation-fastapi | 0.50b0 |
| opentelemetry-exporter-otlp-proto-http | 1.29.0 |
| asyncpg | 0.30.0 |
| psycopg[binary] | 3.2.3 |
| pgvector | 0.3.6 |
| inngest | 0.4.9 |
| httpx | 0.28.1 |
| structlog | 24.4.0 |
| modal | 0.73.82 |

## Remaining (out of scope for brief 20)

- Agno Team definitions: briefs 24/25
- Adapter implementations: brief 21
- Tool implementations: brief 22
- Inngest durable functions: brief 27
- `usage_events` table DDL: brief 10 / migration 010
- `agno_sessions` schema DDL: brief 10 / migration 014
