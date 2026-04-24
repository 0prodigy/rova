# Control-Plane / Data-Plane & BYOK Billing Research

*For Rova backend architecture. Date: 2026-04-24.*

## TL;DR
- **Split control plane (stateful, small, always-on) from data plane (stateless, bursty, ephemeral)** — every mature agent platform does this (LangGraph Platform, Inngest, Temporal, Modal).
- **Rova control plane = Inngest + Supabase Postgres + LangGraph checkpointer**. Rova data plane = Modal sandboxes spawned per tick; no long-lived per-user VM.
- **Sleeping between ticks is free if state lives in Postgres, not in a running process.** Inngest `step.sleepUntil` + LangGraph checkpointer → 10k sleeping runs cost ~zero compute, only DB rows.
- **BYOK stack: LiteLLM Proxy (OSS) for routing + budgets + key pass-through + usage callbacks, writing to our `usage_events` table.** Portkey/Helicone/OpenRouter add value but are paid SaaS or narrower. Start with LiteLLM; layer Helicone only if we need a richer UI.
- **Markup model: charge Rova platform fee flat; add % markup only when the user consumes a Rova-provided key.** Mirror Vercel AI Gateway / LangSmith — show per-call USD and who paid.
- **Rate limiting = `upstash-ratelimit` (Redis sliding window) keyed by `user:provider:capability`**. Metering write path = async queue → batched Postgres INSERT; never block request.

---

## A. Control-plane / data-plane topology

### Patterns observed
- **LangGraph Platform**: control plane = API + Postgres checkpointer + task queue; data plane = task workers that load checkpoint, run one graph superstep, persist, exit. Sleeping runs = rows in `checkpoints`. No running compute.
- **Inngest**: control plane = event bus + durable-state store + scheduler; data plane = user's own serverless functions invoked per step. `step.sleep` is stateless (DB row).
- **Temporal Cloud / Hatchet**: identical split — history in cluster, worker polls for tasks. Temporal charges per action, not per sleeping workflow.
- **Modal sandboxes**: start in ~1 s, can `pause`/`resume`, billed per-second of wall time. Best for *short-burst agent-authored code exec*. **Not** cost-viable as long-lived per-user VMs (you'd pay 24×7).
- **E2B sandboxes**: similar primitive, stronger at persistent filesystem snapshots (resume within ~500 ms). Priced per vCPU-second. Same conclusion: don't keep them alive between ticks.
- **Daytona**: dev-workspace orientation, overkill for agent ticks.

### Recommended Rova topology

```mermaid
flowchart LR
  subgraph CP[Control Plane]
    IG[Inngest Cloud] --- PG[(Supabase Postgres:<br/>checkpoints, agent_runs,<br/>approval_queue, usage_events)]
    LF[Langfuse] -.trace.- PG
  end
  subgraph DP[Data Plane - ephemeral]
    MFN[Modal Function:<br/>rova-agent tick]
    MSB[Modal Sandbox:<br/>code-exec tool only]
  end
  NX[Next.js app] -->|HTTP| CP
  IG -->|invoke step| MFN
  MFN -->|load/save checkpoint| PG
  MFN -->|LLM call via| LLP[LiteLLM Proxy on Modal]
  MFN -.spawn for code tool.-> MSB
  LLP -->|async log| PG
```

**Component choice**

| Layer | Choice |
|---|---|
| Event/durability | **Inngest** (locked per ADR-002) |
| Workflow state | **LangGraph Postgres checkpointer** on Supabase |
| Tick execution | **Modal Function** (not sandbox) — one invocation per tick, ~3–10 s, exits |
| Agent-authored code exec | **Modal Sandbox** spawned on demand, torn down at tick end |
| LLM gateway | **LiteLLM Proxy** (self-hosted on Modal, one container) |
| Rate limit | Redis (Upstash free) + `upstash-ratelimit` |
| Trace | Langfuse cloud |

### Sandbox / run lifecycle
`QUEUED → LOADING_STATE (read checkpoint) → RUNNING_TICK → PERSISTING (write checkpoint + observations + usage in one Tx) → {SLEEPING | WAITING_APPROVAL | COMPLETE | ERROR}`. **SLEEPING and WAITING_APPROVAL are pure DB states** — no compute. Inngest re-entry on timer/event reloads checkpoint and runs the next tick.

### What persists where (between ticks)
- **Postgres**: checkpoint blob (LangGraph), `agent_runs.state`, `agent_observations`, `approval_queue`, `usage_events`, short-term memory (`agent_memory_short`).
- **pgvector**: long-term memory only.
- **Nowhere else**: no in-memory caches survive a tick; no per-user sandbox stays warm.

### Cost at scale (sleeping runs)
| Concurrent sleeping runs | Compute | Storage |
|---|---|---|
| 100 | $0 | <1 MB |
| 1k | $0 | ~50 MB |
| 10k | $0 | ~500 MB, Inngest free tier (50k steps/mo) tight — plan $20 tier |

Active tick cost dominates: ~$0.0001 Modal-seconds per tick + LLM spend. Sleeping is free because no VM is pinned per user.

---

## B. BYOK + usage-metered billing

### Stack comparison

| Tool | Role | Fit |
|---|---|---|
| **LiteLLM Proxy** | OSS, OpenAI-compatible, virtual keys, per-key budgets, BYOK pass-through, success/failure callbacks | **Core of our stack** |
| Portkey | Paid SaaS; adds guardrails, config UI | Skip v1 |
| Helicone | Paid; strong log UI, async logging | Optional Langfuse alternative — skip, we already have Langfuse |
| OpenRouter | Hosted model router; they take margin | Use as *upstream* from LiteLLM for long-tail models |
| Vercel/Cloudflare AI Gateway | Closed-source reverse proxy | Inspiration only |

### Recommended: **LiteLLM Proxy** single instance on Modal, routing to Gemini direct + OpenRouter; callbacks POST to `/internal/usage` → enqueue → batch INSERT into `usage_events`.

### `usage_events` additions
Already has: `user_id, run_id, category, model, units, cost_usd, meta, occurred_at`. Add:
- `key_source` enum (`platform_key`, `byok`) — drives markup.
- `provider` text (`gemini`, `openai-via-openrouter`, …).
- `request_id` text — LiteLLM callback id, dedupe.
- `prompt_tokens`, `completion_tokens` int.
- `latency_ms` int.
- Index `(user_id, occurred_at desc)` and `(request_id)` unique.

### Metering write path
Agent tick → LiteLLM proxy → model → response streams back. LiteLLM's **async success callback** fires *after* response; it POSTs a compact JSON to an internal FastAPI endpoint that pushes onto a **Redis Stream**. A separate Modal cron drains the stream in 1-second batches into Postgres. **Request path never waits on DB writes.**

### Rate limiting
`upstash-ratelimit` (TypeScript) or `slowapi` / `limits` (Python) backed by Upstash Redis. Key = `rl:{user_id}:{provider}:{capability}`. Sliding window 60 s + daily counter. Budget checks read `usage_monthly` materialised view. LiteLLM also enforces virtual-key budgets as defense-in-depth.

### Markup vs BYOK computation
- **BYOK path**: user's Zernio/LLM key is stored encrypted in `profiles`; LiteLLM receives it via `x-user-llm-key`. `cost_usd` still recorded (for display), but invoice line = **platform fee only**. `key_source='byok'`.
- **Platform-key path**: LiteLLM uses Rova's key. Billed cost = `cost_usd * (1 + markup_pct)`, markup_pct per tier (e.g. 20 % Launch, 10 % Scale). `key_source='platform_key'`.
- Settings page shows: "This month — Platform: $X.XX (incl. 20 % fee) · BYOK: $Y.YY (passthrough)".

---

## Three patterns to copy verbatim
1. **LangGraph Postgres checkpointer schema + save/load API** — `langchain-ai/langgraph` `libs/checkpoint-postgres/`. MIT. Gives us durable tick state for free.
2. **LiteLLM proxy `callbacks` + virtual-key budget enforcer** — `BerriAI/litellm` `litellm/proxy/hooks/`. MIT. Drop-in BYOK + metering.
3. **Inngest `step.sleepUntil` + cron-triggered agent entry** — `inngest/inngest-py` examples `examples/fast_api_agent/`. Apache-2.0. Exact shape we want for goal-run loops.

## Risks
- **Inngest free-tier ceiling** (50k steps/mo). 10k users × a few ticks/day = blown quickly. Plan $20 tier by 1k active users, or fall back to Temporal self-host.
- **LiteLLM proxy SPOF**: single container on Modal. Mitigate with 2 replicas + Modal health checks; callbacks are retried.
- **Metering lag**: async path means budget enforcement is ~1 s stale; pair with LiteLLM in-process budget for hard stop.
- **Modal sandbox cold start** for code-exec tool (~1 s) — acceptable; cache warm pool if it hurts.
- **Cost reconciliation drift**: provider invoice vs our `usage_events` sum. Monthly reconcile job that diffs and alerts > 2 %.
