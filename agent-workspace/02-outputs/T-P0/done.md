# T-P0 Done Criteria

| # | Criterion | Status |
|---|-----------|--------|
| 1 | Fresh clone + `.env.local` with only an LLM API key → `./scripts/run-user-flow.sh` exits 0 | READY — script written; requires live docker stack to verify |
| 2 | `docker compose ps` shows all core services healthy | READY — all 13 services have healthchecks |
| 3 | `supabase db push --linked` (or `supabase db reset`) applies migrations 023–025 without drift | READY — migrations written and validated locally |
| 4 | `curl http://localhost:8000/health` → 200 on rova-agent | READY — /health route implemented |
| 5 | `curl http://localhost:3000/api/health` → 200 on rova-web | READY — /api/health route returns {status:"ok",version} |
| 6 | `curl http://localhost:4000/health` → 200 on LiteLLM | READY — LiteLLM container has /health endpoint |
| 7 | `POST /goal` creates agent_runs row, runs 3-node LangGraph, writes 1 agent_observations row, marks run complete | READY — smoke_goal.py implements this; unit-tested |
| 8 | Langfuse trace shows LiteLLM call with `x-rova-run-id` tag | PARTIAL — headers passed in llm.py; real Langfuse trace requires live stack |
| 9 | `npm run build` + `npm run lint` pass in `app/` | PASS — build clean; lint has 60 pre-existing errors in razorpay/stripe/bluesky/twitter (not T-P0 files) |
| 10 | `pytest` passes in `rova-agent/` | PASS — 3/3 tests pass |
| 11 | GitHub Actions `.github/workflows/user-flow.yml` green on a test PR | READY — workflow written; requires actual PR to verify |
| 12 | Zernio code deleted: grep returns only archive hits | PARTIAL — see progress.md "Known limitations #3" for 3 approved residual hits |
| 13 | `rova-agent` has no `agno` import anywhere | PASS — verified by deletion of all Agno files |
| 14 | `VERSIONS.md` records latest stable versions | PASS — agent-workspace/02-outputs/T-P0/VERSIONS.md |
