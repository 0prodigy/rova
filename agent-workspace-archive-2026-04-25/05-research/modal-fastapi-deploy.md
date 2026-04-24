# Modal.com FastAPI + LangGraph Agent Deployment Recipe (April 2026)

A practical guide to deploying long-running AI agent services on Modal's serverless infrastructure.

## 1. Minimal FastAPI + Modal Setup

```python
# main.py
import modal
from fastapi import FastAPI, Request
from contextlib import asynccontextmanager
import os

app = modal.App(name="social-agent")
image = modal.Image.debian_slim(python_version="3.12").pip_install(
    "fastapi==0.104.1", "langgraph==0.2.1", "python-dotenv"
)

# Load secrets at container startup
@asynccontextmanager
async def lifespan(app: FastAPI):
    app.state.supabase_url = os.getenv("SUPABASE_URL")
    app.state.zernio_key = os.getenv("ZERNIO_API_KEY")
    yield

web_app = FastAPI(lifespan=lifespan)

@web_app.post("/invoke")
async def invoke_agent(request: Request):
    """Entry point for agent execution."""
    data = await request.json()
    return {"status": "queued", "task_id": data.get("task_id")}

@app.function(image=image, concurrency_limit=10, memory=1024)
@modal.asgi_app()
def fastapi_app():
    """Serve FastAPI app with ASGI."""
    return web_app
```

**Pattern**: `@app.function() + @modal.asgi_app()` returns the FastAPI instance. `@modal.concurrent` allows multiple concurrent requests (built-in with ASGI).

## 2. Secrets & Environment Variables

**Modal Secrets are workspace-wide, not per-app.** Manage via:
- Dashboard: Settings → Secrets
- CLI: `modal secret create my-secret KEY1=value1 KEY2=value2`
- Per-function: `@app.function(secrets=[modal.Secret.from_name("my-secret")])`

```python
@app.function(image=image, secrets=[modal.Secret.from_name("api-keys")])
async def agent_task(user_id: str):
    """Task with injected secrets."""
    supabase_url = os.getenv("SUPABASE_URL")  # Set by secret
    zernio_key = os.getenv("ZERNIO_API_KEY")  # Per-request override
    return {"user_id": user_id}
```

**Free-tier limits**: Starter plan ($30/mo credit) supports unlimited secrets; no size limit documented.

## 3. Long-Running Agent Execution

For a LangGraph agent that may run 1–30 min with retries:

```python
@app.function(
    image=image,
    timeout=1800,  # 30 min max; default 10 min
    retries=modal.Retries(max_retries=2, backoff_coefficient=1.5),
    concurrency_limit=5
)
def run_agent(task_id: str, graph_state: dict) -> dict:
    """Long-running agent with automatic retry & timeout handling."""
    from langgraph.graph import StateGraph
    from langchain_core.runnables import RunnableLambda
    
    # Build graph
    workflow = StateGraph(...)
    workflow.add_node("plan", plan_node)
    workflow.add_node("execute", execute_node)
    # ... wire edges ...
    
    app_compiled = workflow.compile(checkpointer=MemorySaver())
    
    # Run synchronously (Modal blocks until done, max 30 min)
    result = app_compiled.invoke(graph_state)
    return result
```

**Choice**: Use `@app.function()` directly (synchronous) for workflows <30 min. For longer jobs, emit a task ID and use `spawn()` for fire-and-forget:

```python
# Fire async: call from web endpoint
@app.function(timeout=300)
async def queue_agent_job(user_id: str, goal: str):
    """Queue job, return immediately."""
    job = run_agent.spawn(user_id, {"goal": goal})
    return {"job_id": job.object_id}

# Client polls /api/job/{job_id} to get result
```

**Note**: No `enqueue()` in Modal's public API. Use `spawn()` for background execution, `call()` for synchronous.

## 4. CPU Image & Python Version

```python
image = modal.Image.debian_slim(python_version="3.12").pip_install(
    "fastapi", "langgraph", "langchain", "anthropic"
)
```

**Recommended**: `debian_slim(python_version="3.12")` (Python 3.12 released Oct 2024, stable as of April 2026).

**Resource defaults**: 0.125 CPU cores + 128 MiB RAM per container. Request more:
```python
@app.function(image=image, cpu=1.0, memory=2048)  # 1 CPU, 2 GB
```

## 5. Cold Start Mitigation

```python
@app.function(
    image=image,
    keep_warm=1,  # Always keep 1 container warm
    cpu=0.5, memory=512
)
@modal.asgi_app()
def fastapi_app():
    return web_app
```

**Cost**: `keep_warm=1` charges continuously. CPU costs ~$0.000009/sec ($0.032/hr for 0.5 CPU). Plan: 1–2 containers for prod, 0 for dev.

**Free tier**: $30/mo credit = ~50 hours CPU-time at 0.5 CPU, or 25 hours at 1 CPU.

## 6. Free Tier Limits (Starter Plan, April 2026)

- **$30/month compute credit** (no rollover month-to-month)
- **3 workspace seats**
- **100 active containers max**
- **10 concurrent GPUs** (not CPU-limited)
- **No per-secret limit**; no request-per-second limit documented

**Estimate**: $30 credit = ~50–200 CPU-hours depending on function complexity.

For high-throughput production (>1000 calls/day), upgrade to paid plan.

## 7. Deploy on Push (GitHub Actions)

Create `.github/workflows/deploy.yml`:

```yaml
name: Deploy to Modal

on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v4
        with:
          python-version: "3.12"
      - run: pip install modal
      - run: modal token set --token-id ${{ secrets.MODAL_TOKEN_ID }} --token-secret ${{ secrets.MODAL_TOKEN_SECRET }}
      - run: modal deploy --force main:app
```

**Setup**:
1. Generate token: `modal token new`
2. Add `MODAL_TOKEN_ID` + `MODAL_TOKEN_SECRET` to GitHub repo Secrets
3. Replace `main:app` with your app module + object name

## 8. Local Development

```bash
# Terminal 1: Live-reload dev server (temp endpoint, dies on Ctrl+C)
modal serve main:app

# Terminal 2: Test
curl http://localhost:8000/docs  # Swagger UI
curl -X POST http://localhost:8000/invoke -d '{"task_id": "123"}'

# One-off execution (no server, just run function)
modal run main:run_agent --user-id=alice --goal="grow_followers"
```

**Difference**: `serve` = temporary web server; `run` = execute function once.

## 9. Observability & Logging

Modal captures all stdout/stderr automatically. View via CLI:

```bash
modal logs main:fastapi_app  # Stream logs
modal logs --poll main:run_agent  # Poll task logs
```

**OpenTelemetry integration**: Modal's Python SDK does not yet have native OTLP export. Use `print()` and parse logs, or emit logs to Supabase/external service:

```python
import logging
import json

logger = logging.getLogger(__name__)
handler = logging.StreamHandler()
handler.setFormatter(logging.Formatter('%(asctime)s [%(name)s] %(message)s'))
logger.addHandler(handler)

@app.function()
def agent_task():
    logger.info(json.dumps({"event": "step", "node": "plan", "duration": 5.2}))
```

Langfuse keys: Pass via secrets, emit traces from agent code:

```python
from langfuse import Langfuse
langfuse = Langfuse(api_key=os.getenv("LANGFUSE_KEY"))
```

## References

- [Modal Web Endpoints (ASGI/FastAPI)](https://modal.com/docs/guide/webhooks)
- [Modal Images & Python Versions](https://modal.com/docs/guide/images)
- [Modal Secrets Management](https://modal.com/docs/guide/secrets)
- [Modal Timeouts (24-hour max)](https://modal.com/docs/guide/timeouts)
- [Modal Cold Start & `keep_warm`](https://modal.com/docs/guide/cold-start)
- [Modal Pricing](https://modal.com/pricing)
- [Modal Continuous Deployment](https://modal.com/docs/guide/continuous-deployment)
- [Modal LangGraph Example](https://modal.com/docs/examples/agent)
- [Modal Reference: Function](https://modal.com/docs/reference/modal.Function)
- [OpenTelemetry Logs Guide](https://opentelemetry.io/docs/specs/otel/logs/)
- [LangGraph Overview](https://docs.langchain.com/oss/python/langgraph/overview)
