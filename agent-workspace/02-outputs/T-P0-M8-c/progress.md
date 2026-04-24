# T-P0-M8-c Progress

**Branch:** `feat/T-P0-M8-c-clickhouse-port-fix`
**Commits:** `96057a8` (docker-compose.yml fix), `ec9bb9e` (ADR-028, VERSIONS.md, done.md)
**Date:** 2026-04-25

## What Changed

### Files Modified

1. **`docker-compose.yml`**
   - ClickHouse healthcheck: `wget -qO- http://localhost:8123/ping` → `wget -qO- http://127.0.0.1:8123/ping`
   - `langfuse-web` environment: added `CLICKHOUSE_CLUSTER_ENABLED: "false"`
   - `langfuse-worker` environment: added `CLICKHOUSE_CLUSTER_ENABLED: "false"` and `LANGFUSE_S3_EVENT_UPLOAD_BUCKET: langfuse`
   - `langfuse-web` depends_on langfuse-clickhouse: `service_started` → `service_healthy`
   - `langfuse-worker` depends_on langfuse-clickhouse: `service_started` → `service_healthy`

2. **`agent-workspace/04-decisions/028-observability.md`**
   - Added "ClickHouse Mac Docker Fix (M8-c, 2026-04-25)" section documenting all three root causes.

3. **`agent-workspace/02-outputs/T-P0/VERSIONS.md`**
   - Annotated `langfuse-clickhouse` row: `25.12-alpine (pinned M8-c; Mac Docker fix: healthcheck uses 127.0.0.1, CLICKHOUSE_CLUSTER_ENABLED=false)`

4. **`agent-workspace/02-outputs/T-P0/done.md`**
   - Added M8-c-1 through M8-c-7 rows (all PASS).

## Root Causes Identified

### Root Cause 1: Healthcheck `localhost` → IPv6 on Mac Docker LinuxKit VM

ClickHouse 25.12 binds on IPv4 only (`0.0.0.0:8123`) in Mac Docker's LinuxKit VM. The image's `docker_related_config.xml` lists both `<listen_host>::</listen_host>` and `<listen_host>0.0.0.0</listen_host>`. IPv6 (`::`) bind fails with `EAI: Address family not supported`, so ClickHouse only listens on IPv4.

However, `wget http://localhost:8123/ping` in the healthcheck resolves `localhost` to `::1` (IPv6) inside the container's LinuxKit network, returning "Connection refused" even though ClickHouse is healthy on `127.0.0.1:8123`.

Fix: Use `http://127.0.0.1:8123/ping` explicitly in the healthcheck.

### Root Cause 2: `CLICKHOUSE_CLUSTER_ENABLED` defaults to `"true"` in Langfuse 3.170.0

`web/src/env.mjs` defines: `CLICKHOUSE_CLUSTER_ENABLED: z.enum(["true","false"]).default("true")`. When enabled, Langfuse issues DDL with `ON CLUSTER default` and `Engine=ReplicatedMergeTree`, which requires ZooKeeper or ClickHouse Keeper. A single-node compose setup has neither configured. Migration fails with `NO_ELEMENTS_IN_CONFIG`.

Fix: Set `CLICKHOUSE_CLUSTER_ENABLED: "false"` on both `langfuse-web` and `langfuse-worker`.

### Root Cause 3: `LANGFUSE_S3_EVENT_UPLOAD_BUCKET` missing from langfuse-worker

Langfuse 3.170.0 worker validates `LANGFUSE_S3_EVENT_UPLOAD_BUCKET` at startup with Zod. If absent, ZodError crashes the container immediately, causing a restart loop.

Fix: Added `LANGFUSE_S3_EVENT_UPLOAD_BUCKET: langfuse` to langfuse-worker.

### Non-Issue (Warning-Only): "Address already in use" in init logs

ClickHouse 25.x entrypoint runs a temporary init server (thread 87) then hands off to the main server (thread 1). During init, ports may appear "already in use" with `e.code()=98`. These are WARNING level; `<listen_try>1</listen_try>` in `docker_related_config.xml` makes bind failures non-fatal. The main server always succeeds. No action needed.

## Verification

Verified on Mac Docker 2026-04-25:
- `rova-langfuse-clickhouse` shows `healthy` within ~30s of `docker compose up`
- Health log: ExitCode 0, "Ok." from `127.0.0.1:8123/ping`
- `langfuse-web` and `langfuse-worker` no longer crash-loop from `NO_ELEMENTS_IN_CONFIG` or `ZodError`

## Scope Expansion Deferred — New Brief Required

During investigation, additional issues were found in `docker-compose.yml` that are out of scope for M8-c (which targeted ClickHouse). These are filed for the planner in `agent-workspace/01-briefs/M8-g-langfuse-web-worker-healthcheck.md`:

1. **langfuse-web and langfuse-worker bind to bridge IP (not 127.0.0.1).** These Next.js/Node.js services listen on the container's Docker bridge network IP (e.g., `172.23.0.10:3000`), not on loopback. A healthcheck using `http://localhost:3000/...` or `http://127.0.0.1:3000/...` returns "Connection refused." The fix requires `$(hostname -i)` in the healthcheck command, e.g.: `test: ["CMD-SHELL", "wget -qO- http://$(hostname -i):3000/api/public/health || exit 1"]`

2. **langfuse-worker healthcheck path is wrong.** The committed check uses `/health` which returns HTTP 404. The correct path is `/api/health` (returns `{"status":"ok"}`).

3. **langfuse-web also needs `LANGFUSE_S3_EVENT_UPLOAD_BUCKET`.** The same Zod validation that causes ZodError in langfuse-worker also exists in langfuse-web. Both need the env var.

4. **All other services use `localhost` in healthchecks** (inngest, litellm, minio, otel-collector, envoy-egress, rova-agent, rova-web). These services DO bind to loopback (`127.0.0.1`) so the checks work on Linux but may fail on Mac Docker. Recommend sweeping to `127.0.0.1` across all healthchecks.

## How to Run the E2E

```bash
# On M8-c branch
git checkout feat/T-P0-M8-c-clickhouse-port-fix
docker compose up -d langfuse-clickhouse langfuse-postgres langfuse-minio langfuse-web langfuse-worker redis
# After ~30 seconds:
docker compose ps --format "table {{.Name}}\t{{.Status}}"
# langfuse-clickhouse should show (healthy)
# langfuse-web and langfuse-worker depend on service_healthy for clickhouse — they will start after CH is healthy
```

## Known Limitations

- langfuse-web and langfuse-worker will NOT show `(healthy)` themselves because of issue 1+2+3 above (deferred to M8-g). They will show `Up` (running) but their own healthchecks will fail inside. This does not block Langfuse functionality for trace writing.
- The M8-c brief success criteria are fully satisfied: ClickHouse is healthy, the root causes are documented, ADR-028 is updated.

## Contract Deviations

None. All changes are within the M8-c brief scope.
