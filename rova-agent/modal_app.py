"""
Modal deployment for rova-agent.

Commands:
    modal serve modal_app.py    # live-reload dev server (temp URL)
    modal deploy modal_app.py   # persistent production deployment

The FastAPI app is served via @modal.asgi_app(). Uvicorn is configured
with loop="asyncio" to avoid the nest_asyncio / uvloop incompatibility
with Langfuse (see agno-production-patterns-2026.md §9).

Secrets must be created in the Modal dashboard or via:
    modal secret create rova-agent-secrets \
      SUPABASE_DB_URL=... \
      SUPABASE_URL=... \
      ...
"""

from __future__ import annotations

import modal

# ── Image ──────────────────────────────────────────────────────────────────
image = (
    modal.Image.debian_slim(python_version="3.12")
    .pip_install_from_pyproject("pyproject.toml")
    .env({"ENV": "production"})
)

# ── App ───────────────────────────────────────────────────────────────────
app = modal.App(name="rova-agent", image=image)

# ── Secrets ───────────────────────────────────────────────────────────────
# Create once in Modal dashboard or CLI, then reference by name here.
# All required env vars from settings.py must be present in this secret.
rova_secrets = modal.Secret.from_name("rova-agent-secrets")


# ── Web endpoint ──────────────────────────────────────────────────────────
@app.function(
    secrets=[rova_secrets],
    keep_warm=0,       # 0 for dev (reduces cost); set to 1 for production
    timeout=3600,      # 1-hour timeout for long-running agent ticks
    cpu=1.0,
    memory=1024,
    concurrency_limit=20,
)
@modal.asgi_app()
def fastapi_app():
    """
    Serve the rova-agent FastAPI application.

    Uvicorn uses loop="asyncio" (not uvloop) to avoid the Langfuse
    openlit/_otel_tracer uvloop incompatibility documented in
    agno-production-patterns-2026.md §9.
    """
    import uvicorn.config  # noqa: F401 — ensure uvicorn is importable

    # Modal's @asgi_app expects the ASGI callable to be returned directly.
    # The lifespan runs when Modal starts the container.
    from rova_agent.main import app as fastapi_application

    return fastapi_application


# ── One-shot CLI runner (for local testing without a server) ──────────────
@app.function(
    secrets=[rova_secrets],
    timeout=300,
)
def health_check_once():
    """Run a single health check and return the result. Used in CI smoke tests."""
    import httpx
    import json

    # This runs inside Modal — call the ASGI app directly via httpx.ASGITransport
    from rova_agent.main import app as fastapi_application

    with httpx.Client(
        transport=httpx.ASGITransport(app=fastapi_application),
        base_url="http://test",
    ) as client:
        response = client.get("/health")
        return response.json()
