# Rova

Rova is a goal-completion AI agent platform: give it a goal, it plans backwards from it and
executes autonomously — writing observations, requesting human approval where required, and
reporting progress through an operator dashboard. It's built as a small "engine" plus a
`products/<slug>/` convention for dropping in new domain agents (skills + tools + prompts +
migrations + UI) without touching the core.

Two products are built on top of it end-to-end:

- **SEO Auditor** — crawls a domain, runs an on-page audit, compiles a prioritized action plan.
- **CareerOps** — sources jobs (Greenhouse/Lever/Ashby/Naukri/URL paste), parses a resume,
  scores the match, tailors the resume, and runs an ATS checklist.

Both read/write through the same engine primitives (LLM gateway, DB access, memory/retrieval,
HITL forms, job sourcing), which is the actual thing being exercised here — the products are
proof that the engine holds up across two unrelated domains, not the end goal in themselves.

## Status — what's real right now

This was pivoted from an earlier social-scheduling tool (`agent-workspace/00-plan` and
`NORTH-STAR.md` keep that history) into the generic platform above. Per the project's own
phase tracker (`NORTH-STAR.md`):

- **Done:** engine extraction (`system/`), both product PoCs running end-to-end against a real
  domain / real job boards, dynamic JSON-Schema HITL forms, shared pgvector memory across
  products, LLM-judge benchmarking harness, multi-tenant auth with per-user RLS.
- **In progress:** marketing page + pricing are live; billing runs through **Razorpay in test
  mode only** (Stripe env vars exist but the integration isn't implemented); no analytics
  wiring yet; no product has been sold to a real paying user.
- **Scaffold, not implemented:** platform adapters (LinkedIn, Instagram, etc.) — env vars and
  ADRs exist for these but no code ships yet. Treat anything under "Future candidates" in
  `NORTH-STAR.md`'s product roster as not started. (Caveat: `rova-agent/src/rova_agent/adapters/providers/`
  already holds substantial working LinkedIn provider code — it's just never registered in
  `adapters/config.py`, so none of it runs today.)

`rova-agent/README.md` and root `DEPLOYMENT.md` predate the pivot (they describe an
Agno/Modal-based architecture this repo no longer uses) and are kept only as historical
record — **`DEPLOY.md` is the current deployment guide**, and this file is the current overview.

## Architecture

| Component | What it is |
|---|---|
| `rova-agent/` | FastAPI + LangGraph (+ `deepagents`) agent runtime, Python 3.12. LLM calls go through LiteLLM only — no direct provider SDK calls in app code. |
| `app/` | Next.js 16 + React 19 operator dashboard ("rova-web"). Dynamic UI surface driven by a JSON-Schema + RFC-6902-patch component contract. |
| `system/` | Thin façade the products import (`system.db`, `system.llm`, `system.skills`, …) so product code never reaches into `rova_agent` internals directly. |
| `products/<slug>/` | Per-domain drop: skills (with `SKILL.md` frontmatter), tools, prompts, its own `ext_<slug>` Postgres schema + migrations, and UI starter config. `seo_auditor`, `career_ops`, and a `_settings` meta-product exist today. |
| Self-hosted stack | Postgres (pgvector) + Redis + Inngest OSS (durable triggers) + LiteLLM (LLM gateway, 3 routed roles) + Langfuse (+ ClickHouse + MinIO, LLM observability) + OTel collector + Envoy (egress proxy, deny-all default). All run via `docker-compose.yml` — no paid vendor account is required to run the core path. |
| Auth/DB/storage | Supabase — local via the Supabase CLI for dev, or a hosted Supabase project. |

## Quick start

```bash
git clone <repo-url> rova
cd rova
cp .env.example .env.local
# edit .env.local — set at minimum ANTHROPIC_API_KEY (or another LLM provider key)
./scripts/run-user-flow.sh
```

`run-user-flow.sh` builds the docker images, brings up Supabase-local + the OSS stack, applies
all migrations, seeds a test user, submits a smoke goal end-to-end, and exits 0 on success —
this is also what CI runs on every PR.

Day-to-day, `make help` lists the shorter commands (`make up` / `make down` / `make health` /
`make test`); see `DEPLOY.md` for the full guide, service URLs, and the required-vs-optional env
var table.

## Testing

- `rova-agent`: pytest, 41 test files under `rova-agent/tests/` (`cd rova-agent && uv run pytest -q`).
- `app`: Vitest unit tests (12 files under `app/src/**/__tests__`) + a Playwright e2e spec.
- CI (GitHub Actions): `rova-agent-ci.yml` runs ruff + pyright + pytest on every change under
  `rova-agent/`; `user-flow.yml` runs the full docker-compose E2E smoke goal on every PR.

## Directory structure

```
rova/
  app/                    Next.js dashboard (rova-web)
  rova-agent/             FastAPI + LangGraph agent runtime
  system/                 Shared engine façade (db/llm/skills helpers) products import
  products/               Per-domain products: seo_auditor/, career_ops/, _settings/
  infra/
    litellm/              LiteLLM router config (3 model roles)
    otel-collector/       OTel collector config (→ Langfuse OTLP)
    envoy/                Egress proxy, deny-all default
    supabase/migrations/  Legacy DB migrations (26 files, 005–030) — superseded, not applied by make/CI
  supabase/migrations/    Actually-applied DB migrations (10 files) — wired into make migrate + apply-local-migrations.sh
  scripts/                Dev + CI scripts (build, dev-up/down, seed, smoke tests)
  agent-workspace/        Planning docs, ADRs, phase tracker, per-task outputs
  docker-compose.yml      Core OSS stack
  .env.example            All env vars documented (repo root + rova-agent/)
  DEPLOY.md               Current deployment guide
  NORTH-STAR.md           Vision, phase tracker, decisions ledger — read this first
```

## On the commit history

The 196 commits here span one week (2026-04-25 to 2026-05-02), including the mid-week pivot
away from the original social-scheduling direction. Development was orchestrated through
Claude Code sub-agents (`rova-implementer` / `rova-debugger`, see `.claude/agents/` and
`CLAUDE.md`) working off the phase tracker and ADRs in `agent-workspace/` — that folder is
kept as-is because it's the actual design record, not added-after-the-fact documentation.

## License

MIT — see [LICENSE](LICENSE).
