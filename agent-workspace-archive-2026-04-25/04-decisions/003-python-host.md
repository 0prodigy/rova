# ADR 003 — Python Host: Modal.com

## Context
Need a host for the FastAPI rova-agent service capable of long-running Python processes with cheap idle cost.

## Decision
**Modal.com** primary. Fly.io as fallback if Modal hits quota or deploy blockers. Both meet freemium rule.

## Consequences
- Modal's $30/mo credit covers well beyond v1 traffic.
- AI-workload optimised (GPU capacity if we later add local models).
- Tight coupling to Modal's `@app.function` primitive — we keep FastAPI on top so migration to Fly is `modal_app.py` rewrite only.

## Alternatives rejected
- **Fly.io** — viable fallback; harder free tier for Python warm pool.
- **Render/Railway** — paid-only cold start penalties.
- **Vercel serverless** — per-request timeouts too tight for LangGraph ticks.
