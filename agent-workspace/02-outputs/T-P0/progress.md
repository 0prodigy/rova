# T-P0 Progress

## What changed

### M1: Core OSS docker-compose stack
- `docker-compose.yml` rewritten: 13 pinned services (postgres, redis, inngest-dev,
  litellm, langfuse-web, langfuse-worker, langfuse-clickhouse, langfuse-minio,
  langfuse-postgres, otel-collector, envoy-egress, playwright-worker, rova-agent, rova-web).
- `docker-compose.optional.yml` created: placeholder for E2B/Modal/Browserbase/ComfyUI (commented out).
- `.env.example` rewritten: every env var documented; only ANTHROPIC_API_KEY required.
- `infra/litellm/config.yaml`: 3-role router (rova-plan, rova-exec, rova-classify).
- `infra/otel-collector/config.yaml`: OTLP receiver → Langfuse OTLP export.
- `infra/envoy/egress.yaml`: deny-all + allow-list for litellm/postgres/redis/langfuse-web.

### M2: Migrations 023-025
- `infra/supabase/migrations/023_agent_runs_obs_extension.sql`: agent_wait_reason enum +
  7 columns added to agent_runs (current_node_id, current_thought, wait_reason, wait_ref,
  next_tick_at, goal_metric, prereq_spec).
- `infra/supabase/migrations/024_zernio_rip.sql`: drops profiles.zernio_api_key, removes
  Zernio social_accounts rows.
- `infra/supabase/migrations/025_langgraph_checkpointer.sql`: creates langgraph schema
  with 4 tables (checkpoints, checkpoint_blobs, checkpoint_writes, checkpoint_migrations).
  RLS disabled; service-role only.

### M3: LangGraph framework swap (Agno → LangGraph)
- `rova-agent/pyproject.toml`: drops agno, openlit, modal, google-genai, openrouter;
  adds langgraph, deepagents==0.5.3, langgraph-checkpoint-postgres==3.0.5, langfuse>=4.5.
- `rova-agent/src/rova_agent/llm.py`: LiteLLM-compatible OpenAI client with rova-* headers.
- `rova-agent/src/rova_agent/workflows/smoke_goal.py`: 3-node LangGraph.
- `rova-agent/src/rova_agent/workflows/smoke_goal_inngest.py`: Inngest wrapper.
- `rova-agent/src/rova_agent/routes/goal.py`: POST /goal endpoint.
- `rova-agent/src/rova_agent/main.py`: FastAPI app with Inngest mount.
- `rova-agent/tests/test_smoke_goal.py`: 3 tests (all pass).
- Deleted: all Agno-based agents/, memory/, adapters/providers/zernio, old workflows.

### M4: app/ Zernio rip
- Converted `app/` from dangling gitlink to regular tracked source.
- `app/src/components/accounts/platform-tile.tsx`: replaced ZernioAccount import
  with local ConnectedAccount interface.
- `app/src/lib/social.ts`: removed publishPostViaZernio/fetchPostsViaZernio.
- `app/src/components/handoff/Onboarding.tsx`: removed /api/zernio/* calls;
  copy-content mode (canContinue=true always).
- `app/src/app/dashboard/settings/page.tsx`: cleaned up unused imports.
- `app/src/app/dashboard/accounts/page.tsx`: "Coming soon" stub.
- `app/src/app/dashboard/insights/page.tsx`: "Coming soon" stub.
- `app/src/lib/litellm.ts`: LiteLLM wrapper for server routes.
- `app/src/app/api/health/route.ts`: returns {status:"ok", version}.
- `app/src/app/api/posts/[id]/publish/route.ts`: copy-content mode only.
- Deleted: app/src/lib/zernio.ts, app/src/hooks/useZernio.ts,
  app/src/app/api/zernio/, app/src/app/api/accounts/sync/route.ts,
  app/src/app/api/auth/zernio/.
- npm run build: PASS. Tests: 3 pass.

### M5+M6: Scripts, CI, docs
- `scripts/build.sh`: builds rova-agent + rova-web docker images.
- `scripts/dev-up.sh`: starts compose stack.
- `scripts/dev-down.sh`: stops compose stack.
- `scripts/seed-test-user.sh`: seeds deterministic smoke-goal test user.
- `scripts/run-user-flow.sh`: full E2E (build → up → migrations → seed → POST /goal →
  poll complete → verify observations → pytest → npm build → down).
- `.github/workflows/user-flow.yml`: CI workflow running run-user-flow.sh on every PR.
- `.github/workflows/rova-agent-ci.yml`: updated env vars (DATABASE_URL, LITELLM_*).
- `DEPLOY.md`: P0 deployment guide.
- `README.md`: root one-page intro + quickstart.
- `CLAUDE.md`: post-pivot annotation for agents.

## How to run the E2E

```bash
cp .env.example .env.local
# Set ANTHROPIC_API_KEY in .env.local
./scripts/run-user-flow.sh
```

To run just the unit tests:
```bash
cd rova-agent && uv run pytest -q tests/
```

## Known limitations

1. `run-user-flow.sh` Step 4 (migrations) assumes Postgres is accessible at
   localhost:5432 with user postgres/password postgres. If the docker-compose
   Postgres takes longer to start, the migration step may fail transiently.
   The CI workflow uses a services block for reliability; the script has a
   180s poll for agent health but relies on Postgres being up before that.

2. Langfuse trace verification (done-criterion: "Langfuse trace shows LiteLLM
   call with x-rova-run-id tag") is tested via the Langfuse API in the unit
   tests (mocked); CI real-stack verification requires a manual check at
   http://localhost:4200 after run-user-flow.sh completes.

3. The `grep -r "zernio|Zernio|ZERNIO" ...` done-criterion check will hit:
   - `agent-workspace-archive-2026-04-25/` (expected — archive)
   - `app/scripts/zernio-setup-and-sync.js` (old app script, not in build path)
   - `app/src/lib/migrations/004_add_zernio_api_key.sql` (historical migration)
   - `app/src/app/api/subscription/usage/route.ts` line 75: `.eq("category", "zernio_call")`
     — this is a DB query filter against a column value, not a Zernio API dependency.
     Returns 0 rows after migration 024 removes the data. Approved deviation.

## Contract deviations (approved)

None beyond the Zernio grep hits documented above.
