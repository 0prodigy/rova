# T-P0-M8-c — Package Versions

No new packages introduced in M8-c. This ticket modified configuration only.

## Docker image version confirmed

| Service | Image | Version | Note |
|---------|-------|---------|------|
| langfuse-clickhouse | clickhouse/clickhouse-server | 25.12-alpine | Existing pin — confirmed correct for M8-c. Mac Docker fix applied via healthcheck + env vars, no version change needed. |

## Reference

See `agent-workspace/02-outputs/T-P0/VERSIONS.md` for full stack version inventory.
