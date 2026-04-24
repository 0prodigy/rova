# Observability — Langfuse + OpenTelemetry + Grafana Cloud

Status: LOCKED.

## 1. Three planes

| Plane | Stack | Purpose |
|-------|-------|---------|
| LLM | Langfuse Cloud (free 50k obs) | Every LLM call: prompt, completion, tokens, model, score |
| App | OpenTelemetry SDKs -> Grafana Cloud OTLP | HTTP, DB, tool spans; service-to-service trace |
| Logs/metrics | Grafana Loki + Mimir (free tier) | Structured logs, custom counters |

## 2. Trace propagation Next.js -> FastAPI -> Zernio

- Next.js: `@vercel/otel` or `@opentelemetry/sdk-node` with OTLP-HTTP exporter configured via `OTEL_EXPORTER_OTLP_ENDPOINT`.
- Next.js -> rova-agent request injects `traceparent` header (W3C).
- rova-agent `FastAPIInstrumentor.instrument_app(app)` picks up inbound `traceparent` and continues the trace.
- rova-agent -> Zernio: `httpx` client instrumented; outbound `traceparent` ignored by Zernio but still logged on our side.
- rova-agent -> Supabase: `asyncpg` instrumentation emits DB span.

Every span has attributes: `rova.user_id`, `rova.run_id`, `rova.node_id`, `rova.goal`, `rova.tool` (where relevant).

## 3. Langfuse wiring

Package: `langfuse` (Python) + `@langfuse/vercel` (not used in v1; Next.js LLM calls go through rova-agent).

Pattern: every LLM invocation wrapped with Langfuse `@observe()` OR via the Gemini wrapper `langfuse_callback`. Per-call metadata:

```python
from langfuse import Langfuse
lf = Langfuse()

with lf.start_as_current_generation(
    name=prompt_id,
    model=model_name,
    input=messages,
    metadata={"user_id": str(user_id), "run_id": str(run_id),
              "node_id": node_id, "goal": goal},
) as gen:
    resp = gemini.generate_content(...)
    gen.end(output=resp.text, usage_details={
        "input": resp.usage.prompt_token_count,
        "output": resp.usage.candidates_token_count,
    })
```

Trace id = LangGraph thread id (run_id) so a single run is one Langfuse trace with many generations.

Scoring: on outcome (interview booked, DM replied) -> `lf.score(trace_id=run_id, name="outcome", value=1.0)`.

Prompt versioning: prompts stored in DB (`prompt_versions`) AND mirrored to Langfuse via `lf.get_prompt(prompt_id)`. File-first at boot; DB/langfuse sync via CI check.

## 4. Cost-per-run reporting

Source: `usage_events` aggregated by `run_id`.

- rova-agent emits `usage_events` row within the same DB transaction as the external call response.
- Rollup materialized view `usage_monthly` refreshed nightly via pg_cron.
- Dashboard pulls from `usage_events` directly for per-run detail.
- Langfuse also reports cost (configured price per model); our DB is the authoritative source to avoid dependency on Langfuse continuity.

## 5. Agent-observation UI source

`/dashboard/agent/runs/[id]` reads:
- `agent_observations` — thought/action/outcome timeline
- `agent_steps` — node-level status + attempts
- `agent_runs` — header
- joined `usage_events`, `guardrail_events`, `approval_queue`
- `otel_trace_id` column on observations used to build "View in Grafana" link
- `langfuse_trace_id` -> "View in Langfuse" link (dev-only)

Realtime via Supabase Realtime channel on `agent_observations` filtered by `run_id`.

## 6. Logs

Structured JSON logs (rova-agent uses `structlog`). Ship to Loki via OTLP or Grafana Agent. Fields: `level, msg, user_id, run_id, node_id, tool, trace_id`. PII never logged raw (zernio api key, DMs truncated to first 40 chars + hash).

## 7. Metrics

Custom counters via OTel metrics:
- `rova.agent.runs.active` (gauge)
- `rova.agent.node.duration` (histogram, tags: node_id, goal, status)
- `rova.tool.cost_usd_total` (counter, tags: tool, provider)
- `rova.guardrail.violations` (counter, tags: category)
- `rova.approval.pending` (gauge)

Grafana dashboards (JSON checked into `infra/grafana/`):
- Agent Health: runs by status, node duration p95, errors
- Cost: USD per run, per tier, per day
- Safety: guardrail violations by category
- Billing: MRR, webhook success, churn

## 8. Alerts (Grafana managed alerts, free tier)

- Agent error rate > 5% over 15 min
- Cost per run p95 > $2 (indicates runaway)
- Guardrail block rate > 20% (indicates prompt regression)
- Webhook failure (Razorpay/Stripe) > 1 in 5 min
- Langfuse exporter lag > 5 min

Alerts route to Slack (free webhook) + email.

## 9. Privacy + retention

- Langfuse trace TTL: 30 days (free tier limit); that's fine for debugging.
- OTel traces in Grafana Cloud: 14-day free retention; acceptable.
- `agent_observations`: 180 days (pg_cron purge).
- Raw prompts in Langfuse redacted for: zernio api key, email addresses, phone numbers (regex scrub middleware in rova-agent observability module).
