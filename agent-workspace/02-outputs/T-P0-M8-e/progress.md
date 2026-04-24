# T-P0-M8-e Progress

## What changed

### Root cause (differs from brief hypothesis)

The brief hypothesized a Docker network ordering issue. The actual root cause was a
**config parse failure** in the OTel collector, causing crash-loop restarts. The
"Failed to resolve 'otel-collector'" entries in rova-agent were a downstream symptom
of Docker's DNS returning no record for a container that was between restarts.

**Primary root cause:** `infra/otel-collector/config.yaml` used shell-style
`${LANGFUSE_OTEL_AUTH:-<default>}` in a YAML string value. The OTel collector's
confmap environment variable provider does NOT support bash-style `:-` default
syntax — it parses `LANGFUSE_OTEL_AUTH:-cGst...` as an attempted URI scheme
expansion, failing with:

```
invalid uri: "LANGFUSE_OTEL_AUTH:-cGstbGYtbG9jYWwtZGV2OnNrLWxmLWxvY2FsLWRldg=="
```

**Secondary issue:** `docker-compose.yml` had no `environment:` block for the
`otel-collector` service, so `LANGFUSE_OTEL_AUTH` was never passed to the container
even when set in `.env.local`.

**Tertiary issue:** The `otel-collector` service healthcheck used `CMD-SHELL` form
which requires `/bin/sh`. The `otel/opentelemetry-collector-contrib` image is
distroless — no shell, no wget, no curl. Every healthcheck attempt failed with
`/bin/sh: no such file or directory`, preventing the container from ever showing
`(healthy)` even when running correctly.

### Fixes applied

**`infra/otel-collector/config.yaml`**
- Changed `Authorization: "Basic ${LANGFUSE_OTEL_AUTH:-<default>}"` to
  `Authorization: "Basic ${env:LANGFUSE_OTEL_AUTH}"` — the correct OTel confmap
  provider syntax that reads from environment without embedded defaults.

**`docker-compose.yml` (otel-collector service)**
- Added `environment:` block with
  `LANGFUSE_OTEL_AUTH: ${LANGFUSE_OTEL_AUTH:-cGstbGYtbG9jYWwtZGV2OnNrLWxmLWxvY2FsLWRldg==}`.
  Compose handles the `:-default` syntax correctly; the default encodes
  `pk-lf-local-dev:sk-lf-local-dev` as base64 (local dev keys).
- Changed healthcheck `test: ["CMD-SHELL", "wget -qO- ..."]` to `test: ["NONE"]`
  since the distroless image has no shell or HTTP client. The health_check extension
  still serves `/health` on port 13133 (now exposed externally as `13133:13133`)
  for external monitoring.

## Files changed

- `infra/otel-collector/config.yaml` — OTel confmap env expansion syntax fix
- `docker-compose.yml` — env block + healthcheck fix for otel-collector service

## How to run the E2E

```bash
# Start the stack
./scripts/dev-up.sh

# Verify OTel collector is running
docker compose ps otel-collector
# Should show: Up ... (no healthcheck failure, no Restarting)

# Verify health endpoint
curl -s http://localhost:13133/health
# Should return: {"status":"Server available", ...}

# Verify DNS from rova-agent
docker compose exec rova-agent python3 -c "import socket; print(socket.gethostbyname('otel-collector'))"
# Should return an IP address (e.g. 172.23.0.12)

# Verify no DNS resolution errors in rova-agent logs
docker compose logs rova-agent | grep -i "failed to resolve"
# Should return empty

# Verify OTel collector logs are clean
docker compose logs otel-collector | tail -20
# Should show "Everything is ready. Begin running and processing data."
```

## Known limitations

- OTel collector Docker healthcheck is disabled (`test: ["NONE"]`) because the
  distroless image has no shell or HTTP client. The health extension HTTP endpoint on
  :13133 is the correct health signal; consider adding an external health probe sidecar
  if health gating is needed for `depends_on`.
- The rova-agent was already running before the fix; it initialized OTel successfully
  because the DNS resolution issue only affected the crash-looping startup period.
  After `docker compose up -d otel-collector` the collector is stable.

## Contract deviations

None. All changes are within the existing configuration surface.

## Planner flag: new playbook warranted

Per protocol §2, this failure mode (OTel confmap env expansion incompatibility with
shell-style defaults) is non-obvious and will recur. A playbook at
`agent-workspace/06-playbooks/otel-collector-env-expansion.md` would prevent future
agents from hitting the same crash loop. Filing here for planner action — did not
write the playbook since this is a configuration+diagnosis ticket and no stuck.md was
needed.
