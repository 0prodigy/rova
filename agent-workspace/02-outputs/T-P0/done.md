# T-P0 Done Criteria

Key: PASS = verified by running the command; WRITTEN = code written but not verified against live stack.

| # | Criterion | Status | Notes |
|---|-----------|--------|-------|
| 1 | Fresh clone + `.env.local` with only LLM key → `./scripts/run-user-flow.sh` exits 0 | WRITTEN | Script written and structured correctly but not run against live docker stack (requires 8+ GB RAM, LLM key, full Docker build). Requires planner live-stack verification. |
| 2 | `docker compose ps` shows all core services healthy | WRITTEN | All 13 services have healthchecks in docker-compose.yml; not verified against running stack |
| 3 | `supabase db push --linked` (or `supabase db reset`) applies migrations 023–025 without drift | WRITTEN | Migrations 023-025 written and reviewed. NOTE: run-user-flow.sh uses raw psql against vanilla postgres container, which may fail for migrations 005-022 that reference Supabase-specific objects (auth schema, pgsodium). Planner should verify whether migrations are meant to run against supabase CLI or raw postgres. |
| 4 | `curl http://localhost:8000/health` → 200 on rova-agent | WRITTEN | /health route implemented; not verified against live container |
| 5 | `curl http://localhost:3000/api/health` → 200 on rova-web | WRITTEN | /api/health route returns {status:"ok",version}; not verified against live container |
| 6 | `curl http://localhost:4000/health` → 200 on LiteLLM | WRITTEN | LiteLLM container config written; not verified against live container |
| 7 | `POST /goal` creates agent_runs row, runs 3-node LangGraph, writes 1 agent_observations row, marks run complete | WRITTEN + UNIT-TESTED | smoke_goal.py unit-tested with MemorySaver + mocked pool; 3/3 pass. Live DB+LiteLLM path not verified. |
| 8 | Langfuse trace shows LiteLLM call with `x-rova-run-id` tag | WRITTEN | Headers passed in llm.py; Langfuse OTel wiring in config; requires live stack to verify trace visibility |
| 9 | `npm run build` + `npm run lint` pass in `app/` | PARTIAL | `npm run build`: PASS. `npm run lint`: 83 problems (60 errors, 23 warnings) — ALL in pre-existing files not modified by T-P0 (razorpay.ts, stripe.ts, bluesky.ts, twitter.ts, useSubscription.ts, middleware.ts). None in T-P0-modified files. Planner waiver needed to count this as passing, or the pre-existing errors must be fixed. |
| 10 | `pytest` passes in `rova-agent/` | PASS | `uv run pytest -q tests/` — 3/3 pass. Run locally 2026-04-25. |
| 11 | GitHub Actions `.github/workflows/user-flow.yml` green on a test PR | WRITTEN | Workflow written; requires actual PR push to verify (not done — brief says "do not push"). |
| 12 | Zernio code deleted: grep returns only archive hits | PARTIAL | Residual hits exist beyond archive — see progress.md "Zernio grep residues" section. Planner approval needed for each. |
| 13 | `rova-agent` has no `agno` import anywhere | PASS | All 11 agno imports removed (tools/ replaced with no-op decorator, prompts/registry.py build_agent() reworked). Verified with grep. |
| 14 | `VERSIONS.md` records latest stable versions | PASS | agent-workspace/02-outputs/T-P0/VERSIONS.md written. |
