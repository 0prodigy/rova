# Rova — Goal-completion agent platform

Rova is a generic goal-completion agent platform. "Goalrunner" is the first product.
The agent takes a user goal, plans backwards from it, and executes actions autonomously
using LangGraph — writing observations, requesting user approvals where required, and
reporting progress through a Next.js dashboard.

## Quick start

```bash
git clone <repo> social-agent
cd social-agent
cp .env.example .env.local
# Edit .env.local — set at minimum:
#   - ANTHROPIC_API_KEY (or another supported LLM provider key)
#   - SUPABASE_URL + SUPABASE_ANON_KEY (from supabase start; or from Supabase Cloud)
./scripts/run-user-flow.sh
```

That script:
1. Builds all docker images (rova-agent, rova-web)
2. Starts Supabase-local (full Postgres + auth + storage via Docker)
3. Applies all DB migrations
4. Seeds a test user
5. Brings up the core OSS stack (LiteLLM, Langfuse, Inngest, Redis, etc.)
6. Submits a smoke goal and verifies run completion
7. Exits 0 on success

**Note:** Supabase keys are auto-injected by `supabase start` — you only need to provide them in `.env.local` if connecting to a remote Supabase instance (not recommended for local dev).

## Architecture

See `agent-workspace/00-plan/10-architecture-v2.md` for the full architecture.

Key components:
- **rova-agent** (FastAPI + LangGraph) — the agent engine, at `rova-agent/`
- **rova-web** (Next.js 15) — the operator dashboard, at `app/`
- **LiteLLM** — unified LLM proxy with 3 roles: rova-plan, rova-exec, rova-classify
- **Langfuse** — self-hosted observability (traces, costs, evals)
- **Inngest OSS** — durable workflow triggers
- **Envoy** — egress proxy with deny-all default

## Post-pivot notes (2026-04-25)

This repo was pivoted from a Zernio-based social scheduling tool to a generic
agent platform. See `agent-workspace/00-plan/10-architecture-v2.md` and
`DEPLOY.md` for what ships now and what is planned.

- Pre-pivot content is archived in `agent-workspace-archive-2026-04-25/`.
- `app/` contains the Next.js front-end. Full UI rebuild is planned for P2.
  Until then, platform-specific pages show "Coming soon".
- ADR-021: Zernio is fully removed. Platform adapters (LinkedIn, Instagram, etc.)
  ship in P5 as optional accelerators (ADR-031 capability doctrine).

## Scripts

| Script | Purpose |
|--------|---------|
| `./scripts/run-user-flow.sh` | Full E2E smoke goal + CI entry point |
| `./scripts/build.sh` | Build docker images |
| `./scripts/dev-up.sh` | Start compose stack |
| `./scripts/dev-down.sh` | Stop compose stack |
| `./scripts/seed-test-user.sh` | Seed smoke-goal test user |

## CI

`.github/workflows/user-flow.yml` — runs `./scripts/run-user-flow.sh` on every PR.
`.github/workflows/rova-agent-ci.yml` — rova-agent lint + pytest on every PR.

## Directory structure

```
social-agent/
  app/                    Next.js dashboard (rova-web)
  rova-agent/             FastAPI + LangGraph agent engine
  infra/
    litellm/              LiteLLM router config (3 model roles)
    otel-collector/       OTel collector config (→ Langfuse OTLP)
    envoy/                Egress proxy deny-all config
    supabase/migrations/  All DB migrations (005-025)
  scripts/                Developer + CI scripts
  docker-compose.yml      Core OSS stack (13 services)
  docker-compose.optional.yml  Optional paid services (commented out)
  .env.example            All env vars documented
  DEPLOY.md               P0 deployment guide
  agent-workspace/        Planning docs, ADRs, briefs, playbooks
```
