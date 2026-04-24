# ADR-028 — Observability & operator visibility

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Depends on research:** `agent-observability.md`.

## Context
Founder's top complaint: "no visibility on what agent is doing / waiting on / next run". Core-path invariant: all observability must work with OSS self-host.

## Decision
**Four-layer observability, all OSS-self-host on the core path. Hosted upgrades are opt-in.**

### Layer 1 — Durable agent state on `agent_runs`
Extend `agent_runs` with six columns (migration T-P3-obs-001):
- `current_node_id text` — which LangGraph node is executing (or last executed before wait).
- `current_thought text` — the ≤200-char structured thought, updated each tick.
- `wait_reason enum('intake','prereq_fix','approval','replan_confirm','scheduled','none')` — why the run isn't advancing.
- `wait_ref uuid` — FK to the waiting artifact (approval_queue row, prereq ticket, etc.).
- `next_tick_at timestamptz` — when Inngest will resume the run.
- `goal_metric jsonb` — KPI vector `{metric: value, target: n}` updated each tick.
Every LangGraph node writes to these columns in the **same transaction** as its outcome. No "log later" patterns.

### Layer 2 — Per-tick `agent_observations`
Append-only thought/action/outcome triples, written in the same transaction as the side effect (prior ADR-009 pattern). Re-used as-is.

### Layer 3 — LLM trace store (Langfuse-self-host)
Self-hosted Langfuse container in `docker-compose.yml`. Trace id propagates from the agent run; every LiteLLM call emits a span via the built-in callback. Hosted Langfuse cloud is an opt-in adapter (switch one env var).

### Layer 4 — App spans (OpenTelemetry)
OTel SDK instruments the Next.js server routes + FastAPI agent runtime + the LiteLLM gateway. Collector ships to whatever backend the user configures; the core compose points at the Langfuse-compatible OTLP endpoint, so one trace pane shows app span + LLM span. Grafana Cloud is opt-in.

### Operator UI
- Page: `/goalrunner/goals/[id]` (and `/<product>/...` equivalent for future products). One page per run.
- Contents:
  - Current state card: node, thought, wait-reason with CTA (approve / fix prereq / cancel), next-tick-at, KPI vector.
  - Live stream: `agent_observations` for this run via Supabase Realtime channel-per-run (`run:<run_id>`).
  - Approval queue inline.
  - Langfuse trace deep-link.
  - Usage rollup: tokens, USD, by role.
- Realtime: Supabase Realtime subscriptions are the core-path transport. No paid websocket service.

### Alerting
- Failures over N retries in a run → write to `operator_alerts` table + notify the user (email via Resend-OSS-alternative or user's configured SMTP; notification in-app via Supabase Realtime).
- Cost anomaly (>2σ over 24h rolling) → same path.

## Alternatives considered
1. **Hosted Langfuse / Grafana Cloud as core.** Rejected — violates core-path invariant. Kept as opt-in adapters.
2. **Custom trace DB.** Rejected — Langfuse substantially solves it; re-implementing is OSS-first anti-pattern.
3. **No OTel, logs-only.** Rejected — correlating a failing agent run across Next.js + FastAPI + LiteLLM without spans is too painful.
4. **Dump-everything-into-Postgres.** Rejected — bloats primary DB; Langfuse uses its own Postgres in compose for traces.

## Consequences
- `docker-compose.yml` gets `langfuse-server` + `langfuse-db`. ADR-030 compose list updated.
- `agent_runs` migration is a prerequisite for the operator UI ticket.
- Every agent action writes three things in one transaction: `agent_observations` row, `agent_runs` column update, outbound side effect. Non-atomic writes are a review-blocker.
- The operator UI is the single pane of glass for "what is the agent doing right now". It must be usable by the founder on their phone at 2am.

## ClickHouse Mac Docker Fix (M8-c, 2026-04-25)

**Image pinned:** `clickhouse/clickhouse-server:25.12-alpine`

**Root causes identified and fixed:**

1. **Healthcheck localhost→127.0.0.1**: ClickHouse 25.12 on Mac Docker's LinuxKit VM does not support IPv6. The image's `docker_related_config.xml` lists `<listen_host>::</listen_host>` and `<listen_host>0.0.0.0</listen_host>`. The IPv6 bind fails (`EAI: Address family not supported`), so ClickHouse successfully listens only on IPv4 `0.0.0.0:8123`. However, `wget http://localhost:8123/ping` in the healthcheck resolves `localhost` to `::1` (IPv6) in the LinuxKit VM, causing the healthcheck to fail even though ClickHouse is healthy. **Fix:** healthcheck uses `http://127.0.0.1:8123/ping`.

2. **CLICKHOUSE_CLUSTER_ENABLED=false**: Langfuse 3.170.0 defaults `CLICKHOUSE_CLUSTER_ENABLED` to `"true"` (defined in `web/src/env.mjs` as `z.enum(["true","false"]).default("true")`). When enabled, Langfuse issues DDL with `ON CLUSTER default` and `Engine=ReplicatedMergeTree`, which requires ZooKeeper or ClickHouse Keeper. A single-node compose setup has no Keeper configured → migrations fail with `NO_ELEMENTS_IN_CONFIG`. **Fix:** set `CLICKHOUSE_CLUSTER_ENABLED: "false"` on both `langfuse-web` and `langfuse-worker`.

3. **LANGFUSE_S3_EVENT_UPLOAD_BUCKET**: Langfuse 3.170.0 worker validates this env var at startup with Zod (`expected string`). Not present in prior config → ZodError crash loop. **Fix:** added `LANGFUSE_S3_EVENT_UPLOAD_BUCKET: langfuse` (same bucket as media uploads in local dev).

**Non-issue (warning-only):** ClickHouse 25.x entrypoint runs a temporary init server (thread 87) then the main server (thread 1). During init, `0.0.0.0` ports may appear "already in use" with `e.code()=98`. These are WARNING level; `<listen_try>1</listen_try>` in `docker_related_config.xml` means the bind failure is non-fatal. The main server (thread 1) always succeeds. No action needed.

**Result:** `langfuse-clickhouse` shows `healthy` in `docker compose ps`. `condition: service_healthy` restored in `langfuse-web` and `langfuse-worker` depends_on.

## References
- `agent-workspace/05-research/agent-observability.md`
- Supabase Realtime: https://supabase.com/docs/guides/realtime
- Langfuse self-host: https://langfuse.com/docs/deployment/self-host
- OpenTelemetry: https://opentelemetry.io/docs/
