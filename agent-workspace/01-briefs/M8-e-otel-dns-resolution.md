# M8-e: Fix OTel collector DNS resolution failure in rova-agent

**Agent Type:** rova-implementer  
**Time Box:** 1h  
**Complexity:** S  
**Depends on:** M8-c (ClickHouse healthcheck must be fixed first; OTel health depends on Langfuse which depends on CH)

## Goal

Fix `Failed to resolve 'otel-collector'` log loops in the `rova-agent` container. OTel traces drop silently (non-blocking for smoke goal), but the log spam indicates a startup-order or network configuration issue.

## Context

M8-c fixed ClickHouse, which unblocks Langfuse startup, which unblocks the OTel collector. Now that the chain is healthy, we can diagnose and fix the DNS resolution issue.

Root cause hypothesis: OTel collector starts but `rova-agent` container tries to resolve the collector's hostname before the network is ready, or the container is on a different Docker network.

## Files to Investigate

1. `docker-compose.yml` — OTel collector service definition + rova-agent service definition
2. `rova-agent/src/rova_agent/observability/otel.py` — OTel client configuration + retry logic

## PLAN

1. **Verify ClickHouse/Langfuse health** (M8-c prerequisite):
   - Run `./scripts/dev-up.sh` locally
   - `docker compose ps` — verify langfuse-clickhouse, langfuse-web, otel-collector all show `(healthy)`
   - If any are unhealthy, the test is inconclusive; escalate

2. **Inspect docker-compose.yml**:
   - Find the `otel-collector` service definition
   - Check its `networks` — ensure it's on the `rova` network (or equivalent) where rova-agent runs
   - Check `depends_on` — verify it depends on langfuse-web or a service that ensures Langfuse is up
   - Find the `rova-agent` service — verify it's on the same network as otel-collector

3. **Test DNS resolution inside rova-agent:**
   - `docker compose exec rova-agent nslookup otel-collector` — should resolve to the collector's IP
   - If it fails, the network is misconfigured; fix the docker-compose networks

4. **Inspect otel.py**:
   - Check the OTLP exporter configuration (likely uses `http://otel-collector:4318/v1/traces`)
   - Check if there's retry logic or a startup timeout
   - If the code retries indefinitely without backoff, add a max-retries limit or startup deadline

5. **Test live:**
   - After any fixes to docker-compose.yml or otel.py, run `./scripts/dev-up.sh` again
   - `docker compose logs rova-agent | grep -i otel` — should have no "Failed to resolve" entries
   - `docker compose logs otel-collector | tail -20` — should show successful OTLP listener startup

6. **Update done.md** — M8-e rows set to PASS

## Success Criteria

- [ ] `docker compose ps` shows all OTel-related services healthy
- [ ] `docker compose exec rova-agent nslookup otel-collector` resolves successfully
- [ ] `docker compose logs rova-agent` has no "Failed to resolve 'otel-collector'" entries
- [ ] OTel collector accepts traces from rova-agent (no connection refused)
- [ ] done.md updated

## Notes

- This is a configuration + diagnosis task, not a code rewrite
- OTel tracing is not required for the smoke goal to complete (traces are nice-to-have for observability)
- If DNS resolves but OTLP endpoint still rejects traces, file a separate ticket — do not attempt to fix the OTLP protocol layer

