# T-P0-M8-e Done Criteria

| Criterion | Status | Evidence |
|---|---|---|
| `docker compose ps` shows OTel collector running (not Restarting) | PASS | `docker compose ps otel-collector` shows "Up" with no restart loop |
| `docker compose exec rova-agent` can resolve `otel-collector` DNS | PASS | `python3 -c "import socket; print(socket.gethostbyname('otel-collector'))"` returns `172.23.0.12` |
| `docker compose logs rova-agent` has no "Failed to resolve 'otel-collector'" entries | PASS | `grep -i "failed to resolve"` returns empty; only log is `otel.initialised` |
| OTel collector accepts OTLP on :4318 (no connection refused) | PASS | Collector logs show "Starting HTTP server" on 0.0.0.0:4318; health endpoint returns `{"status":"Server available"}` |
| OTel collector health endpoint responds | PASS | `curl -s http://localhost:13133/health` returns `{"status":"Server available","upSince":...}` |
| No `invalid uri` config parse errors in collector logs | PASS | Collector starts cleanly — "Everything is ready. Begin running and processing data." |
| done.md updated | PASS | This file |

## Root Cause Summary

Not a network ordering issue (brief hypothesis). Actual cause: `${VAR:-default}` syntax in `infra/otel-collector/config.yaml` is invalid for the OTel confmap provider — the `:-` token is treated as a URI scheme separator, crashing the collector before it binds to any port. This caused the crash-loop, which caused intermittent DNS resolution failures in rova-agent (Docker DNS returns NXDOMAIN for a container between restart attempts).

Fix: moved the default value to `docker-compose.yml` `environment:` block (compose handles `:-`), changed config.yaml to use `${env:LANGFUSE_OTEL_AUTH}` (correct confmap syntax). Also changed healthcheck to `test: ["NONE"]` because the distroless image has no shell.
