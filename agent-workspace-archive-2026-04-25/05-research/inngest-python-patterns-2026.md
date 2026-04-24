# Inngest with Python FastAPI + Modal: Durable Workflows for LangGraph Agents

## Overview

Inngest is a durable workflow platform for event-driven, scheduled, and fan-out tasks. This guide covers integrating Inngest Python SDK with a FastAPI service on Modal, implementing cron-triggered LangGraph agent loops with retry & observability.

## 1. Installation & SDK Setup

```bash
pip install inngest fastapi uvicorn
```

**Register Inngest with FastAPI**:

```python
from inngest import Inngest, FunctionConfig
from inngest.fast_api import serve
from fastapi import FastAPI

app = FastAPI()
client = Inngest(app_id="social-agent")

# Mount Inngest routes
serve(app, client=client, functions=[...])
```

- `Inngest(app_id)`: Creates client scoped to your service
- `serve()`: Registers HTTP routes (`/api/inngest/`*) for webhook + sync operations
- Functions passed to `serve()` register their schemas with Inngest

## 2. Polling vs. Webhooks vs. Signed Requests

**Local Dev**: `INNGEST_DEV=1` enables polling mode. Dev server auto-discovers your app on ports 3000–9999.

```bash
INNGEST_DEV=1 uvicorn main:app --reload
```

**Production**: Inngest sends signed POST requests to your webhook URL. Modal app endpoint (e.g., `https://my-modal-app--function.modal.run/api/inngest/`) receives function triggers.

**Modal Webhook Support**: Modal's HTTP endpoints support signed webhooks. Configure INNGEST_SIGNING_KEY env var (issued by Inngest dashboard) to verify signatures.

**Trade-off**: Polling has latency; signed webhooks are fast but require stable public URL.

## 3. Event Schema & Step Idempotency

**Event Structure**:

```python
@client.create_function(
    fn_id="reconcile-goals",
    trigger=inngest.TriggerEvent(event="goal.updated"),
)
async def reconcile_goals(ctx: inngest.Context) -> dict:
    event_data = ctx.event.data  # {"goal_id": "...", "user_id": "..."}
    return {"processed": True}
```

**Idempotency Contract**: Once `step.run()` completes, Inngest caches its output. Re-execution skips that step, returning cached result.

```python
async def reconcile_goals(ctx: inngest.Context):
    user_id = ctx.event.data["user_id"]
    
    # Runs once per (user_id, goal_id) combo
    result = await ctx.step.run(
        "fetch-goal",
        lambda: fetch_goal(user_id),
        id=f"goal-{user_id}"  # Idempotency key
    )
    return result
```

## 4. Cron Triggers: Daily Wakeup & Weekly Reports

```python
from inngest import CronTrigger

@client.create_function(
    fn_id="daily-agent-wakeup",
    trigger=inngest.CronTrigger(cron="0 9 * * *", tz="America/New_York"),
)
async def daily_wakeup(ctx: inngest.Context) -> None:
    """Triggers LangGraph agent loop every day at 9 AM ET"""
    await ctx.step.run("invoke-agent", lambda: invoke_langgraph_agent())

@client.create_function(
    fn_id="weekly-goal-report",
    trigger=inngest.CronTrigger(cron="0 9 * * 1", tz="America/New_York"),
)
async def weekly_report(ctx: inngest.Context) -> None:
    """Every Monday, compile goal progress"""
    summary = await ctx.step.run("summarize-goals", summarize_user_goals)
    await ctx.step.run("send-email", lambda: send_goal_summary(summary))
```

## 5. Fan-Out & Parallel Steps with LangGraph

**Pattern**: Trigger agent for each user/account, collect results.

```python
import asyncio
from langgraph.graph import StateGraph

async def invoke_langgraph_agent(user_id: str, goals: list) -> dict:
    """Run LangGraph agent, return outcome"""
    # ... LangGraph node definitions ...
    graph = StateGraph(State).add_nodes(...).compile()
    return await graph.ainvoke({"user_id": user_id, "goals": goals})

@client.create_function(
    fn_id="multi-user-agent-batch",
    trigger=inngest.TriggerEvent(event="batch.agent.run"),
)
async def multi_user_batch(ctx: inngest.Context) -> dict:
    """Fan-out: invoke agent for all active users"""
    user_ids = await ctx.step.run("fetch-active-users", fetch_active_users)
    
    # Parallel step: run agent for each user
    agents = [
        (lambda uid=u: invoke_langgraph_agent(uid, goals=[]))
        for u in user_ids
    ]
    
    results = await ctx.step.parallel(
        *[(lambda f=agent: ctx.step.run(f"agent-{i}", f)) 
          for i, agent in enumerate(agents)]
    )
    
    # Collect outcomes
    return {
        "run_id": ctx.run_id,
        "user_count": len(results),
        "outcomes": results,
    }
```

**Parallel Limits**: Max 1,000 steps; use fan-out (unlimited) for >1K parallelism via event emission.

```python
# Fan-out: emit per-user events, each triggers separate function
for user_id in user_ids:
    await ctx.step.send_event("agent.user.run", {"user_id": user_id})
```

## 6. Retries & Exponential Backoff

```python
@client.create_function(
    fn_id="resilient-agent-call",
    trigger=inngest.TriggerEvent(event="agent.invoke"),
    retries=3,  # Retry up to 3 times
)
async def resilient_agent(ctx: inngest.Context) -> dict:
    """Auto-retry on failure with exponential backoff"""
    try:
        return await ctx.step.run(
            "invoke-agent",
            lambda: invoke_langgraph_agent(ctx.event.data["user_id"]),
        )
    except Exception as e:
        ctx.logger.error(f"Agent failed: {e}", extra={"attempt": ctx.attempt_number})
        raise
```

**Backoff Formula** (default): `min(exponential(attempt, base=2) + jitter, 32 seconds)`
- Attempt 0: ~1s
- Attempt 1: ~4s
- Attempt 2: ~16s

Customize via `retries=FunctionRetries(max_retries=5, initial_delay=500)` (milliseconds).

## 7. Free Tier Limits (April 2026)

**50k executions/month free**, then volume discounts.
- **Execution**: Function invocation counts as 1 execution.
- **Steps**: Each `step.run()`, `step.sleep()`, etc. adds 1 step cost.
- **Max Payload**: 256 KB per event.
- **Retention**: 7 days logs, 30 days runs on free tier.

For example, a daily cron + 100 users × 3 steps each = ~300 steps/day × 30 = 9k steps/month (well under 50k).

## 8. Observability: Dashboard + OpenTelemetry

**Built-in Dashboard**:
- View runs, step timings, logs in Inngest console
- Waterfall trace view shows step dependencies
- Query runs via SQL (Inngest Insights)

**OpenTelemetry Exporter** (optional):

```python
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.grpc.trace_exporter import OTLPSpanExporter
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

exporter = OTLPSpanExporter(endpoint="otel-collector:4317")
provider = TracerProvider()
provider.add_span_processor(BatchSpanProcessor(exporter))
trace.set_tracer_provider(provider)
```

Inngest automatically emits OpenTelemetry spans for each step; export to SigNoz, Datadog, etc.

## 9. Local Dev Loop: `inngest-cli dev`

```bash
# Terminal 1: Start your app
INNGEST_DEV=1 uvicorn main:app --reload

# Terminal 2: Start dev server (auto-discovers your app)
npx inngest-cli dev

# Open http://localhost:8288
# - Functions tab: view, invoke, test
# - Logs tab: see execution output
# - Send test events: curl -X POST http://localhost:8228/e/goal.updated ...
```

**Test Invocation**: Click "Invoke" in dev UI, provide JSON payload, execute immediately.

## 10. Minimal Example: Goal Trigger → Daily Cron → Agent Loop

```python
# events.py
from dataclasses import dataclass

@dataclass
class GoalData:
    user_id: str
    goal_id: str
    description: str

# agent.py
from langgraph.graph import StateGraph
from typing import Any

async def run_goal_agent(user_id: str, goal_id: str) -> dict:
    """LangGraph agent evaluates & refines goal"""
    # Node: retrieve_goal → analyze → generate_plan → store_result
    # (simplified)
    return {"goal_id": goal_id, "plan": "Increase engagement by 20%"}

# main.py
from inngest import Inngest, TriggerEvent, CronTrigger
from inngest.fast_api import serve
from fastapi import FastAPI
import logging

app = FastAPI()
client = Inngest(app_id="social-agent")
logger = logging.getLogger(__name__)

@client.create_function(
    fn_id="goal-daily-agent",
    trigger=CronTrigger(cron="0 9 * * *", tz="UTC"),
)
async def daily_goal_agent(ctx):
    """Each day, invoke agent for pending goals"""
    # Step 1: Fetch pending goals
    goals = await ctx.step.run(
        "fetch-pending-goals",
        fetch_pending_goals
    )
    
    # Step 2: Run agent for each goal
    results = []
    for goal in goals:
        outcome = await ctx.step.run(
            f"agent-{goal['id']}",
            lambda g=goal: run_goal_agent(g["user_id"], g["id"]),
        )
        results.append(outcome)
    
    # Step 3: Record outcomes in DB
    await ctx.step.run(
        "store-outcomes",
        lambda r=results: store_agent_outcomes(r),
    )
    
    logger.info(f"Daily agent run complete: {len(results)} goals processed")
    return {"goals_processed": len(results), "run_id": ctx.run_id}

@client.create_function(
    fn_id="goal-updated",
    trigger=TriggerEvent(event="goal.updated"),
)
async def on_goal_updated(ctx):
    """User creates/edits goal → emit event → daily cron picks it up"""
    goal_id = ctx.event.data["goal_id"]
    ctx.logger.info(f"Goal {goal_id} queued for next daily run")
    return {"queued": True}

# Helper functions (stubbed)
async def fetch_pending_goals() -> list:
    return [{"id": "g1", "user_id": "u1", "desc": "Grow audience"}]

async def store_agent_outcomes(results: list) -> None:
    for r in results:
        print(f"Stored outcome for {r['goal_id']}")

# Mount Inngest
serve(app, client=client, functions=[daily_goal_agent, on_goal_updated])

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=3000)
```

**Flow**:
1. User creates goal → emits `goal.updated` event
2. Daily cron (9 AM UTC) triggers `daily_goal_agent`
3. Fetches pending goals → invokes `run_goal_agent()` for each (parallel steps)
4. LangGraph agent analyzes goal, generates plan
5. Step 3 stores outcomes in DB
6. View trace & logs in Inngest dashboard

---

## References

- [Inngest Python SDK – Getting Started](https://www.inngest.com/docs/getting-started/python-quick-start)
- [Inngest Python SDK – Reference](https://www.inngest.com/docs/reference/python)
- [FastAPI Integration Guide](https://www.inngest.com/docs/guides/frameworks/fastapi)
- [Inngest Steps & Workflows](https://www.inngest.com/docs/learn/inngest-steps)
- [Handling Idempotency](https://www.inngest.com/docs/guides/handling-idempotency)
- [Step Parallelism](https://www.inngest.com/docs/guides/step-parallelism)
- [Cron Triggers & Scheduled Functions](https://www.inngest.com/docs/guides/scheduled-functions)
- [Inngest Sleeps](https://www.inngest.com/docs/features/inngest-functions/steps-workflows/sleeps)
- [Local Development](https://www.inngest.com/docs/local-development)
- [Usage Limits](https://www.inngest.com/docs/usage-limits/inngest)
- [Inngest Pricing](https://www.inngest.com/pricing)
- [Inngest GitHub – Python SDK](https://github.com/inngest/inngest-py)
- [Enhanced Observability with Inngest](https://www.inngest.com/blog/enhanced-observability-traces-and-metrics)
- [inngest · PyPI](https://pypi.org/project/inngest/)
