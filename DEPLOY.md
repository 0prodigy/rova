# Rova P0 — Deployment Guide

This document covers the P0 skeleton: what ships, how to run it, and where it runs.
Full production deployment (P4+) will extend this document.

## What ships in P0

- **rova-agent** — FastAPI service with LangGraph engine, Inngest durable triggers,
  LiteLLM-based LLM egress, Langfuse observability.
- **rova-web** — Next.js 15 front-end (Zernio removed; platform adapters ship P5).
- **Core OSS stack** — Postgres (pgvector), Redis, Inngest OSS dev server, LiteLLM proxy,
  Langfuse (web + worker + ClickHouse + MinIO), OTel collector, Envoy egress proxy.

## Prerequisites

- Docker 25+ with buildx
- Docker Compose v2
- At least one LLM provider key (Anthropic, OpenAI, or Google)
- 8 GB RAM recommended (Langfuse ClickHouse needs ~2 GB)

## Local developer quickstart

```bash
git clone <repo>
cd social-agent
cp .env.example .env.local
# Edit .env.local — set ANTHROPIC_API_KEY (minimum required)
./scripts/run-user-flow.sh
```

`run-user-flow.sh` builds all images, brings up the full stack, applies migrations,
seeds a test user, drives one smoke goal through the agent, and tears down.
Exits 0 on success.

## Individual scripts

| Script | Purpose |
|--------|---------|
| `./scripts/build.sh` | Build rova-agent and rova-web docker images |
| `./scripts/dev-up.sh` | Bring up the compose stack in the background |
| `./scripts/dev-down.sh` | Tear down (data volumes preserved) |
| `./scripts/seed-test-user.sh` | Seed the deterministic smoke-goal test user |
| `./scripts/run-user-flow.sh` | Full E2E smoke goal (used in CI) |

## Environment variables

See `.env.example` for the full list. Only one is required to get started:

| Variable | Required | Default |
|----------|----------|---------|
| `ANTHROPIC_API_KEY` | One of the 3 LLM keys | — |
| `OPENAI_API_KEY` | OR this | — |
| `GEMINI_API_KEY` | OR this | — |
| `LITELLM_MASTER_KEY` | Yes | — |
| `LANGFUSE_PUBLIC_KEY` | No | `pk-lf-local-dev` |
| `LANGFUSE_SECRET_KEY` | No | `sk-lf-local-dev` |
| `SUPABASE_URL` | For cloud Supabase | — |
| `SUPABASE_SERVICE_ROLE_KEY` | For cloud Supabase | — |

## Service URLs (local)

| Service | URL |
|---------|-----|
| rova-agent | http://localhost:8000 |
| rova-web | http://localhost:3000 |
| LiteLLM | http://localhost:4000 |
| Langfuse | http://localhost:4200 |
| Inngest dev server | http://localhost:8288 |
| Postgres | localhost:5432 |
| Redis | localhost:6379 |

## Migrations

Migrations live in `infra/supabase/migrations/`. They are applied in order by
`run-user-flow.sh`. Against a cloud Supabase project:

```bash
supabase link --project-ref <your-project-ref>
supabase db push
```

Against local Supabase (Supabase CLI):
```bash
supabase start
supabase db reset
```

## CI

GitHub Actions runs `./scripts/run-user-flow.sh` on every PR
(`.github/workflows/user-flow.yml`). Red blocks merge.

## Core-path invariant

The stack works with only an LLM key + OSS self-host. No paid-vendor account
is required to run the smoke goal. Platform adapters (LinkedIn, Instagram, etc.)
are accelerators that ship in P5 (ADR-031).

## Architecture

See `agent-workspace/00-plan/10-architecture-v2.md` for the full P0 architecture.
Key ADRs: ADR-020 (LangGraph), ADR-021 (Zernio exit), ADR-022 (Envoy egress),
ADR-024 (LiteLLM), ADR-026 (Inngest), ADR-028 (Langfuse), ADR-030 (deployment),
ADR-031 (capability doctrine).
