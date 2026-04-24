# T-P0 — Package Versions

Pinned versions for all new dependencies introduced in T-P0.
"Latest stable" as of 2026-04-25.

## Python (rova-agent)

| Package | Version | Role |
|---------|---------|------|
| langgraph | >=1.0,<2.0 | Agent state-machine runtime |
| deepagents | ==0.5.3 | Plan-and-Execute pattern layer |
| langgraph-checkpoint-postgres | ==3.0.5 | Durable Postgres checkpointer |
| langfuse | >=4.5,<5 | Observability SDK (v4 API) |
| openai | >=1.58,<2 | OpenAI-compatible client for LiteLLM |
| psycopg-pool | >=3.2,<4 | Async Postgres connection pool |
| anyio | >=4.8.0,<5 | Required by deepagents transitive dep |

## Docker images (pinned in docker-compose.yml)

| Service | Image | Version |
|---------|-------|---------|
| postgres | pgvector/pgvector | pg16 |
| redis | redis | 7.4-alpine |
| inngest-dev | inngest/inngest | v1.18.0 |
| litellm | ghcr.io/berriai/litellm | v1.81.12-stable.patch.2 |
| langfuse-clickhouse | clickhouse/clickhouse-server | 25.12-alpine (pinned M8-c; latest stable at 2026-04-25; Mac Docker fix: healthcheck uses 127.0.0.1, CLICKHOUSE_CLUSTER_ENABLED=false) |
| langfuse-minio | minio/minio | RELEASE.2025-07-23T15-54-02Z |
| langfuse-postgres | pgvector/pgvector | pg16 |
| langfuse-web | langfuse/langfuse | 3.170.0 |
| langfuse-worker | langfuse/langfuse-worker | 3.170.0 |
| otel-collector | otel/opentelemetry-collector | 0.123.0 |
| envoy-egress | envoyproxy/envoy | v1.38.0 |
| playwright-worker | mcr.microsoft.com/playwright | v1.59.1-jammy |

## Node.js (rova-web / app/)

Locked in `app/package-lock.json`. Key packages already present:
- next: 15.x (existing)
- openai: existing (for LiteLLM compat via `app/src/lib/litellm.ts`)
