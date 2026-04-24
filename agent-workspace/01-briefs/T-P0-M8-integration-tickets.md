# T-P0 M8 Integration Tickets

## Overview

Six queued M8 tickets must complete before P0 closure. Four can run in parallel; two have dependencies. Total estimated effort: ~6h wall-clock (2h parallel execution gain).

## Dependency Graph

```
M8-a (migrations reconcile)
  ↓
M8-b (Inngest SDK upgrade) ← M8-f (signing key fix)
  ↓
[Live E2E run verification]
  ↓
M8-c (ClickHouse port collision)
M8-d (LiteLLM /health route)  [parallel]
M8-e (OTel DNS) ← M8-c
```

## Parallel Wave 1 (can start now)

### T-P0-M8-a: Reconcile baseline migrations

**Title:** Reconcile baseline migrations 001–004 with `app/src/lib/schema.sql`

**Goal:** M7/M8 shipped with 4 baseline migrations derived from FK error messages, not from the authoritative `schema.sql`. Audit column-by-column; replace if they diverge.

**Files involved:**
- `infra/supabase/migrations/001_initial_profiles.sql`
- `infra/supabase/migrations/002_social_accounts.sql`
- `infra/supabase/migrations/003_subscriptions.sql`
- `infra/supabase/migrations/004_add_zernio_api_key.sql`
- `app/src/lib/schema.sql` (authoritative reference)

**Done Criteria:**
1. Diff all 4 migrations against schema.sql CREATE TABLE statements (line-by-line)
2. Document any column divergences (name, type, constraint, default, index)
3. If diverges: rewrite migration to match schema.sql exactly, re-run migrations against local Postgres, verify zero errors
4. If identical: document as verified, note in VERSIONS.md
5. Update `agent-workspace/02-outputs/T-P0/done.md` row "M8-a" with outcome

**Complexity:** M (2h)
**Depends on:** ADR-022 (schema ownership)

---

### T-P0-M8-d: LiteLLM /health route auth

**Title:** Document LiteLLM `/health` auth requirement in ADR-024

**Goal:** v1.81+ requires master-key auth on `/health` endpoint. Use `/health/liveliness` for unauthenticated probes.

**Files involved:**
- `infra/litellm/config.yaml` (already hotfixed: confirm `store_model_in_db: false`)
- `docker-compose.yml` (healthcheck already uses `/health/liveliness`)
- `agent-workspace/04-decisions/024-litellm-gateway.md` (ADR-024 — add constraint documentation)

**Done Criteria:**
1. Verify `infra/litellm/config.yaml` has `store_model_in_db: false` (no DB admin UI for T-P0)
2. Add explicit note to ADR-024: "LiteLLM v1.81+ requires `/health/liveliness` for unauthenticated health checks; `/health` requires master-key auth"
3. Verify `docker-compose.yml` healthcheck uses `/health/liveliness`
4. Confirm `scripts/run-user-flow.sh` does not probe `/health` directly (should use `/health/liveliness`)
5. Grep: no other routes probe `/health` without auth context

**Complexity:** XS (30m)
**Depends on:** ADR-024

---

### T-P0-M8-c: ClickHouse startup port collision

**Title:** Fix ClickHouse port collision on Mac Docker

**Goal:** `rova-langfuse-clickhouse` fails with "Address already in use" on 8123/9000/9004/9009 during entrypoint on Mac.

**Root cause investigation:**
- Hotfix in M7 relaxed healthcheck from `service_healthy` to `service_started` (masks the problem)
- Real fix: isolate CH init or pin a CH image version that doesn't double-bind

**Files involved:**
- `docker-compose.yml` (clickhouse service definition)
- `infra/langfuse/docker-compose.langfuse.yml` (if separate)

**Done Criteria:**
1. Verify root cause: run `docker compose up` on a Mac, observe CH startup logs
2. Either:
   - A) Pin ClickHouse image to a known-stable version without double-bind (document in VERSIONS.md)
   - B) Isolate CH init in a separate volume/init script that doesn't trigger multiple bind attempts
3. Test: fresh clone, `./scripts/dev-up.sh`, verify `docker compose ps` shows `langfuse-clickhouse` healthy
4. Remove the `service_started` workaround if root fix applied; restore `service_healthy` if safe
5. Document final choice in ADR-028 (observability)

**Complexity:** M (1.5h)
**Depends on:** ADR-028

---

### T-P0-M8-f: Inngest signing key validation

**Title:** Validate Inngest signing key format at startup

**Goal:** `.env.local` had `INNGEST_SIGNING_KEY=dev` which crashes the Python SDK at `bytearray.fromhex()`. M8 uses a 64-char zero hex dummy, but needs validation to prevent future config errors.

**Files involved:**
- `rova-agent/src/rova_agent/settings.py` (config validation)
- `.env.example` (document the constraint)

**Done Criteria:**
1. Add a startup validator in `settings.py` that:
   - Reads `INNGEST_SIGNING_KEY` env var
   - Asserts it is a valid hex string (64 chars, [0-9a-f])
   - Raises a clear error if invalid (not "Traceback: bytearray.fromhex failed")
2. Update `.env.example` to document: "INNGEST_SIGNING_KEY must be a 64-char hex string (dev mode: 0000...0000)"
3. Test: set INNGEST_SIGNING_KEY to invalid value, verify clear error message on app startup
4. Test: set to valid 64-char hex, verify app starts normally

**Complexity:** XS (30m)
**Depends on:** ADR-026

---

## Parallel Wave 2 (depends on M8-a completion)

### T-P0-M8-b: Upgrade Inngest Python SDK

**Title:** Upgrade Inngest Python SDK for v1.18 dev-server compatibility

**Goal:** Protocol mismatch: inngest-py 0.5.18 rejects v1.18 dev-server payloads with `ServerRequest` Pydantic errors (missing `ctx`, `steps`, `use_api`). Smoke goal POST /goal creates the run row but Inngest callback 500s and LangGraph never runs.

**Files involved:**
- `rova-agent/pyproject.toml` (inngest-py version pin)
- `rova-agent/src/rova_agent/routes/goal.py` (POST /goal endpoint — may need adaptation)
- `rova-agent/src/rova_agent/workflows/smoke_goal_inngest.py` (Inngest wrapper — may need adaptation)
- `rova-agent/src/rova_agent/main.py` (Inngest mount — check API compatibility)

**Done Criteria:**
1. Check inngest-py releases: find a version compatible with v1.18 dev-server
2. Update `pyproject.toml` with new version constraint
3. Run `uv sync` locally to pull new deps
4. Test: run `uv run pytest tests/` locally (3 tests must pass)
5. Test: `docker compose up`, POST /goal, verify Inngest callback succeeds (run row created, agent_observations row written)
6. Update `agent-workspace/02-outputs/T-P0/VERSIONS.md` with new inngest-py version

**Complexity:** M (1.5h)
**Depends on:** M8-a (migrations must be stable first), ADR-026

---

### T-P0-M8-e: OTel collector DNS resolution

**Title:** Fix OTel collector DNS resolution failure in rova-agent

**Goal:** `Failed to resolve 'otel-collector'` loops despite the collector container being on the same docker-compose network. Non-blocking for smoke (traces drop silently), but floods the agent logs.

**Root cause:** Likely a startup-order issue since otel-collector depends_on `langfuse-web` which crash-loops when ClickHouse is unhealthy (→ tied to M8-c).

**Files involved:**
- `docker-compose.yml` (service ordering, depends_on, networks)
- `rova-agent/src/rova_agent/observability/otel.py` (retry/timeout logic)

**Done Criteria:**
1. After M8-c (CH healthcheck fixed), verify otel-collector starts healthy
2. If DNS resolution still fails: check docker network — verify `rova-agent` and `otel-collector` are on the same network
3. If still fails: add startup delay in `rova-agent` to wait for otel-collector health (max 30s)
4. Test: fresh clone, `./scripts/dev-up.sh`, verify `docker compose logs rova-agent | grep -i otel` has no "Failed to resolve" entries
5. Log message should be clean or absent (not looping)

**Complexity:** S (1h)
**Depends on:** M8-c (ClickHouse fix first)

---

## Parallel Wave 3 (live E2E verification — only after M8-a, M8-b, M8-d, M8-f pass)

### T-P0 Live E2E Run

**Title:** Execute `./scripts/run-user-flow.sh` on fresh clone with live Docker

**Goal:** Verify P0 closure: `scripts/run-user-flow.sh` exits 0 with all done criteria PASS (not WRITTEN).

**Pre-requisites:**
- Mac/Linux with Docker daemon
- `ANTHROPIC_API_KEY` set in `.env.local`
- ~8 GB RAM free
- ~10 min wall-clock time

**Steps:**
1. Clone the repo on a fresh machine (or `git clean -fxd`)
2. Copy `.env.example` → `.env.local`
3. Set `ANTHROPIC_API_KEY` with a valid key
4. Run `./scripts/run-user-flow.sh`
5. Capture stdout/stderr
6. Verify exit code = 0
7. Check criteria 1–14 in `done.md`: all should show PASS

**Completion:** Update `done.md` with live-run results

---

## Sequencing

**Day 1:**
- Spawn M8-a, M8-d, M8-f (parallel, no dependencies)
- Spawn M8-c (parallel, can start independently)

**Day 2 (after M8-a, M8-d, M8-f land):**
- Spawn M8-b (depends on M8-a)
- Wait for M8-c to land

**Day 3 (after all 6 land):**
- Spawn live E2E run
- Verify P0 closure

**If live E2E fails:** escalate to planner with root cause + fix ticket

---

## Escalation criteria

If any M8 ticket encounters:
- A breaking change in a locked dependency (e.g., Inngest CLI changed protocol again)
- A hardware/environment issue not reproducible locally (e.g., M8-c on non-Mac)
- A trade-off requiring architectural change (e.g., OTel disabled entirely)

→ Document in a new brief and escalate to planner for decision.

