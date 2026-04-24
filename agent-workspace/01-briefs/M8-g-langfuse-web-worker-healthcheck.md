# M8-g: Fix langfuse-web and langfuse-worker healthchecks (bridge IP + wrong path + missing S3 env)

**Agent Type:** rova-implementer
**Time Box:** 1h
**Complexity:** S
**Filed by:** M8-c implementer (2026-04-25) — discovered out-of-scope during ClickHouse investigation

## Background

M8-c fixed ClickHouse healthcheck (`localhost` → `127.0.0.1`) and the cluster mode crash. During that work, three additional issues were found in `docker-compose.yml` that prevent `langfuse-web` and `langfuse-worker` from reporting `(healthy)` in `docker compose ps`. These were out of scope for M8-c (which targeted ClickHouse only) and are filed here for a separate fix.

## Root Causes

### 1. Bridge IP binding (langfuse-web + langfuse-worker)

`langfuse-web` (Next.js, port 3000) and `langfuse-worker` (Node.js, port 3030) bind to the container's Docker bridge network IP (e.g., `172.23.0.10`) — not to loopback (`127.0.0.1`). Verified inside the container with `netstat -tlnp` showing `172.23.0.10:3000`, not `0.0.0.0:3000` or `127.0.0.1:3000`.

Healthchecks using `http://localhost:...` or `http://127.0.0.1:...` return "Connection refused" even when the service is running correctly.

Fix: Use `$(hostname -i)` in the healthcheck to get the container's bridge IP at runtime:
```yaml
test: ["CMD-SHELL", "wget -qO- http://$(hostname -i):3000/api/public/health || exit 1"]
```

### 2. langfuse-worker healthcheck path is wrong

The existing healthcheck hits `/health` which returns HTTP 404. The correct path is `/api/health` which returns `{"status":"ok"}`.

Current (wrong):
```yaml
test: ["CMD-SHELL", "wget -qO- http://localhost:3030/health || exit 1"]
```

Correct:
```yaml
test: ["CMD-SHELL", "wget -qO- http://$(hostname -i):3030/api/health || exit 1"]
```

### 3. langfuse-web also needs `LANGFUSE_S3_EVENT_UPLOAD_BUCKET`

Langfuse 3.170.0 validates `LANGFUSE_S3_EVENT_UPLOAD_BUCKET` in both `langfuse-web` and `langfuse-worker` at startup with Zod. M8-c added this env var to `langfuse-worker` but not `langfuse-web`. Without it, `langfuse-web` will crash-loop with a ZodError.

Fix: Add `LANGFUSE_S3_EVENT_UPLOAD_BUCKET: langfuse` to `langfuse-web` environment block (same as langfuse-worker).

### 4. (Bonus — low priority) Other services use `localhost` in healthchecks

Services that DO bind to loopback work fine with `localhost` on Linux but may not on Mac Docker. Consider sweeping inngest, litellm, otel-collector, envoy-egress, rova-agent, rova-web to use `127.0.0.1` explicitly. Not blocking but cleaner.

## Files to Edit

- `docker-compose.yml` — three changes to `langfuse-web` and `langfuse-worker` sections

## PLAN

1. Read `docker-compose.yml` langfuse-web and langfuse-worker sections (full service block each)
2. Apply three fixes:
   a. Add `LANGFUSE_S3_EVENT_UPLOAD_BUCKET: langfuse` to `langfuse-web` environment
   b. Fix langfuse-web healthcheck: `localhost:3000/api/public/health` → `$(hostname -i):3000/api/public/health`
   c. Fix langfuse-worker healthcheck: `localhost:3030/health` → `$(hostname -i):3030/api/health`
3. Verify: `docker compose up -d langfuse-web langfuse-worker && docker compose ps`
   - Both should show `(healthy)` within ~60s
4. Update `done.md` with M8-g rows
5. (Optional) Sweep other services to `127.0.0.1`

## Success Criteria

- [ ] `langfuse-web` shows `(healthy)` in `docker compose ps`
- [ ] `langfuse-worker` shows `(healthy)` in `docker compose ps`
- [ ] No ZodError in `docker compose logs langfuse-web`
- [ ] `done.md` updated

## Notes

- The M8-c commit `96057a8` already restored `condition: service_healthy` for ClickHouse in both services' depends_on. That is correct and should remain.
- `$(hostname -i)` works inside Alpine/Debian containers (part of `inetutils` or `busybox`). If not available, use `getent hosts $(hostname) | awk '{print $1}'` as fallback.
- This fix is safe to apply on the M8-c branch or as a new `feat/T-P0-M8-g-...` branch. Recommend new branch.
