# VERSIONS.md — T-P1-W1-supabase-free

Date: 2026-04-25

## Images used in docker-compose-supabase-free.yml

All images are pinned to the same versions as the main docker-compose.yml
(per ADR-030: compose files are product artifacts — pin-for-pin matching
prevents version skew between deploy modes).

| Service | Image | Version | Notes |
|---------|-------|---------|-------|
| redis | redis | 7.4-alpine | Matches main compose |
| inngest-dev | inngest/inngest | v1.18.0 | Matches main compose; note: NOT v1.18-stable (which was wrong in original draft) |
| litellm | litellm/litellm | v1.81.12-stable.patch.2 | Matches main compose |
| langfuse-clickhouse | clickhouse/clickhouse-server | 25.12-alpine | Matches main compose |
| langfuse-minio | minio/minio | RELEASE.2025-07-23T15-54-02Z | Matches main compose |
| langfuse-postgres | pgvector/pgvector | pg16 | Matches main compose |
| langfuse-web | langfuse/langfuse | 3.170.0 | Matches main compose |
| langfuse-worker | langfuse/langfuse-worker | 3.170.0 | Matches main compose |
| otel-collector | otel/opentelemetry-collector-contrib | 0.123.0 | Matches main compose |
| envoy-egress | envoyproxy/envoy | v1.38.0 | Matches main compose |
| playwright-worker | mcr.microsoft.com/playwright | v1.59.1-jammy | Matches main compose |
| rova-agent | local build | ./rova-agent/Dockerfile | Local build |
| rova-web | local build | ./app/Dockerfile | Local build |
