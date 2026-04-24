# M8-c: Fix ClickHouse port collision on Mac Docker

**Agent Type:** rova-implementer  
**Time Box:** 1.5h  
**Complexity:** M

## Goal

Fix ClickHouse startup failures on Mac Docker ("Address already in use" on ports 8123/9000/9004/9009). Identify root cause and apply a permanent fix (not just masking the healthcheck).

## Context

M7 hotfixed the symptom by relaxing the healthcheck from `service_healthy` to `service_started`. This allowed the stack to boot even if CH was unhealthy. But the underlying port collision still occurs on Mac Docker, potentially causing Langfuse trace failures at runtime.

Root causes to investigate:
1. ClickHouse image binding ports multiple times (double-init)
2. Existing process on the host machine using those ports (less likely)
3. Docker Desktop on Mac has port forwarding quirks (e.g., needs `127.0.0.1:port` vs `:port`)

## Files to Investigate & Fix

1. `docker-compose.yml` — ClickHouse service definition
2. `infra/langfuse/docker-compose.langfuse.yml` (if separate)
3. ClickHouse image version in docker-compose (document in VERSIONS.md)

## PLAN

1. **Root cause investigation:**
   - Read `docker-compose.yml` ClickHouse service definition
   - Note the image version, port bindings, entrypoint, volumes
   - Check if there are overlapping or redundant port bindings (e.g., both HTTP and HTTPS on the same port)
   - Note any environment variables that might trigger double-binding
2. **Fix options (choose one):**
   - **Option A (Pin image version):** Find a known-stable ClickHouse version without port collision (e.g., `clickhouse/clickhouse-server:23.x`). Test on your local Mac Docker.
   - **Option B (Isolate init):** Add a startup script that prevents multiple init attempts (e.g., use `chmod +x` on the entrypoint, ensure idempotency).
   - **Option C (Port remapping):** If the collision is real (other process), remap CH ports to non-standard ones (e.g., 8124, 9001, 9005, 9010).
3. **Test the fix:**
   - Fresh clone of the repo
   - `./scripts/dev-up.sh` (or `docker compose up`)
   - Observe ClickHouse startup logs — no "Address already in use" errors
   - Run `docker compose ps` — ClickHouse should show `healthy` (not just `up`)
   - If the stack previously failed at runtime, try running a test query against Postgres to verify Langfuse can write traces
4. **Restore healthcheck (if applicable):**
   - If root fix applied, change `service_started` → `service_healthy` for ClickHouse in docker-compose
   - Re-test to confirm robust startup
5. **Document in ADR-028** — add a note: "ClickHouse image pinned to [version] to avoid Mac Docker port collision on [ports]"
6. **Update `agent-workspace/02-outputs/T-P0/VERSIONS.md`** with the pinned ClickHouse version
7. **Update `done.md`** row M8-c with outcome + which option was chosen

## Success Criteria

- [ ] Root cause identified and documented
- [ ] Fix applied (pinned version, init script, or port remap)
- [ ] `docker compose up` succeeds on Mac Docker without "Address already in use" errors
- [ ] ClickHouse service shows `healthy` in `docker compose ps`
- [ ] ADR-028 updated with the fix + version
- [ ] VERSIONS.md updated
- [ ] `done.md` updated

## Notes

- If you're on Linux/non-Mac, you may not reproduce the issue. Document this as "Cannot reproduce on [OS]" and try to infer the fix from ClickHouse image release notes.
- If the issue persists after pinning, escalate with full `docker compose logs rova-langfuse-clickhouse` output
- ClickHouse is only needed for Langfuse tracing; if it stays unhealthy, traces will not persist, but the smoke goal can still complete

