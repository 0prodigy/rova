# 60 — Gotchas / Known Issues

> Read this doc before starting a new wave or debugging anything. Each entry
> has been hit by ≥1 agent and is non-obvious. If you discover a non-obvious
> fix while working (esp. infra/env/migration/Inngest/Supabase), append a
> new entry in your final commit so the next wave doesn't relearn it.

## Stack bring-up

- `make cloud-dev` brings up Next.js (3000) + rova-agent (8000) against the
  cloud Supabase. Inngest dev needs a separate process:
  ```
  npx inngest-cli@latest dev -u http://localhost:8000/api/inngest --no-discovery
  ```
  Listens on 8288. Without `--no-discovery` it tries to autodiscover apps and
  spams the worker.
- LiteLLM proxy: `cd rova-agent && uv run litellm --config configs/litellm/config.yaml --port 4000`.
  The proxy needs `LITELLM_MASTER_KEY` and at least one upstream provider key
  (`OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY`) in its env. With
  BYOK landed (W2-T1), the proxy is bypassed entirely when a user has a stored
  key — it's only used for the system fallback path.
- ENV split-brain: rova-agent reads `rova-agent/.env.local` only, Next.js
  reads root `.env.local` only. `DATABASE_URL`, `PG_CRYPT_KEY`, etc. must be
  in BOTH. See commit `25fb804`.

## Supabase migrations

- Local apply: `supabase db reset --no-seed` (destructive, wipes data).
  For additive: edit migration files, then `supabase migration up` re-applies.
- Cloud apply: prefer `supabase db push --linked` (additive). The destructive
  alternative is `echo y | supabase db reset --linked --no-seed` — only use
  when you actually want to wipe.
- `supabase migration list` checks the `supabase_migrations.schema_migrations`
  tracker on the remote vs local files. If the remote DB has the table but
  the tracker disagrees (e.g. someone applied SQL by hand), backfill:
  ```
  INSERT INTO supabase_migrations.schema_migrations(version) VALUES ('<ts>') ON CONFLICT DO NOTHING;
  ```
- After ANY new table that needs Realtime: `ALTER PUBLICATION supabase_realtime ADD TABLE public.<table>` AND `ALTER TABLE public.<table> REPLICA IDENTITY FULL`. Otherwise `postgres_changes` subscriptions silently receive nothing.
- `AsyncPostgresSaver` (LangGraph checkpointer) reads `FROM checkpoints`
  unqualified. The `langgraph` schema must be in the `postgres` role's
  `search_path`. Migration `002` already does
  `ALTER ROLE postgres SET search_path TO langgraph, public`. Don't drop
  this. (Commit `fbad224`.)
- `asyncpg` rejects `?options=-c search_path=...` query-string args; the
  role-level fix above is the workaround.

## BYOK + pgcrypto (W2-T1)

- `PG_CRYPT_KEY` is a 32-byte hex string (`openssl rand -hex 32`). It is
  passed as a SQL function argument to `set_user_llm_key` / `get_user_llm_key`,
  NOT stored in the DB. Rotating it invalidates every stored key — no
  automated re-encrypt path; users have to re-paste.
- The decryption RPCs (`get_user_llm_key`) are `SECURITY DEFINER` and
  REVOKE'd from PUBLIC — only `service_role` may call them. If you see
  `function … does not exist` from PostgREST, it means an authenticated
  user hit `/rpc/get_user_llm_key` on the REST API (which they shouldn't
  have access to). Check the GRANT list.
- Provider key validation hits `/v1/models` for Anthropic/OpenAI and
  `/v1beta/models?key=…` for Gemini, with a 10s `AbortController` timeout.
  Some Anthropic keys can `200` on Messages but `403` on `/v1/models` if the
  key was created via the web console with restricted scopes. If validation
  fails for a key that "should work", confirm the user picked the right
  provider, and check key scopes in the provider console.
- `daily_usd_cap` is enforced before each call by summing
  `usage_events.cost_usd` for the user where `occurred_at >= today (UTC)`.
  If `usage_events` rows are missing (e.g. the proxy isn't writing them),
  the cap is effectively infinite. Verify with:
  `SELECT count(*) FROM usage_events WHERE occurred_at::date = CURRENT_DATE;`

## Inngest

- OSS dev binary supports 5-field cron only (1-min minimum). No sub-minute
  crons.
- "fetch failed" with `job_id` in the error usually means: function not
  registered in `main.py` `serve_inngest`, OR worker URL unreachable from
  Inngest's perspective. Check `curl http://localhost:8000/api/inngest`
  first.
- Functions in `workflows/__init__.py:get_all_functions` MUST be exported
  AND added to that registration list. Adding a workflow file alone isn't
  enough — `get_all_functions` is the single source of truth that
  `serve_inngest` consumes.
- Inngest events from Next.js routes go through `inn.gs/e/<INNGEST_EVENT_KEY>`
  in dev too (`INNGEST_BASE_URL` defaults to that). The key in the URL is
  what matters; the `signing_key` is for signed responses, optional in dev.

## Auth + RLS

- Wiped cloud Supabase keeps `auth.users` rows but drops `public.profiles`.
  Existing OAuth users can re-sign-in but lose profile state until their
  next `profiles` insert.
- Create a test user via the Supabase Admin API + service-role key when
  needed. Document the user_id + email so cleanup is possible.
- `getUserIdOrDev()` is the Next.js helper that resolves a Supabase session
  user, falling back to `NEXT_PUBLIC_DEV_USER_ID` when no session is
  present (dev only). Strip `NEXT_PUBLIC_DEV_USER_ID` from prod env, AND
  block the `x-user-id` injection at the edge.

## Match scoring (W2-T3)

- `/api/jobright/match` decides sync vs async by counting unscored jobs
  (`SYNC_THRESHOLD = 50`). >50 fires the `rova/career.match_scoring`
  Inngest event and returns `202` with a `run_id`. The route inserts an
  `agent_runs` row up-front so the run-detail UI can render progress.
- The unscored-job count uses
  `.not("id","in", "(SELECT job_id FROM match_scores WHERE resume_id = '<uuid>')")`.
  PostgREST's `.not("...","in", ...)` requires the value to be a literal
  parenthesised SQL fragment — there is no parameterised binding. The
  `resume_id` is a server-fetched UUID (already validated in the route),
  so it is practically safe, but DO NOT introduce client-supplied input
  into this fragment without escaping.
- `heartbeat_cron` skips `goal='match_scoring'` rows because batch jobs
  routinely outlast the 60s tick budget; otherwise the cron unsticks them
  back to `running` mid-batch and the agent_runs row flaps.

## RunDetail / observability

- Realtime channels: `postgres_changes` filtered to
  `agent_runs.id=eq.<runId>` + `agent_observations.run_id=eq.<runId>`.
  Both tables must be in the realtime publication.
- `current_thought` column may be NULL — no node populates it today.
- Resume on `paused` row with no checkpoint → handler unsticks status to
  running, no graph call. (Commit `f8fa7d6`.)

## Coder + skill loop

- Coder agent currently writes to live repo via subprocess git
  (`coder.py:283-297`). Foot-gun. Wave 3 sandboxes it.
- `skill_library` rows stay at `generated` — no promotion code yet.

## Common dev annoyances

- `pnpm install` may hit Tailwind v4 resolution issues — see commit
  `18ddd7a` for the fix pattern.
- 29 pre-existing lint errors in `app/src` — don't try to fix them in
  passing; they're known. New code must not raise the count.
- `react-hooks/set-state-in-effect`: triggered by any direct `setState` or
  helper-that-calls-setState inside a `useEffect`. Two accepted patterns
  in this repo: (a) inline async IIFE with a `let cancelled = false` guard,
  (b) `useState`-initialiser preload. See `settings/page.tsx` for the
  cancellation-guard form, mirrored in `byok-section.tsx`.
- `.playwright-mcp/` (browser snapshot logs from validator runs) is
  gitignored — never commit those `*.yml`/`*.log` files.

## Locked Inngest event names — DO NOT CHANGE

Once an event name has shipped, downstream listeners (Next.js dispatchers,
other workflows, ops dashboards) have hard-coded the string. Renaming is a
breaking change. New events go under a new name; deprecated ones get a
no-op shim.

- `rova/skill.request`
- `rova/goal.activated`
- `rova/run.card_confirmed`
- `rova/run.outcome_recorded`
- `rova/run.resume.requested`, `rova/run.pause.requested`,
  `rova/run.cancel.requested` (W1-T4)
- `rova/career.match_scoring`,
  `rova/career.match_scoring.complete` (W2-T3)

## Deterministic fleet plans (W2-T2)

- 5 goal kinds bypass the LLM planner:
  `creator_setup`, `creator_compose`, `creator_adapt_post`,
  `creator_schedule_post`, `portal_scan`. The plan + prereq spec is fixed
  Python in `agents/planner.py`. The executor honours each plan node's
  `tool` field via `agents/executor_args.py:ARG_BUILDERS`.
- If a node carries a `tool` not in `ARG_BUILDERS`, the executor falls back
  to LLM tool-pick. Don't rely on this — every deterministic node should
  have a builder.
- The deterministic plan must include
  `{researcher, executor, hitl_composer, observer}` — `_validate_plan`
  enforces this. New fleet kinds must keep that shape.
- `routes/goals.py:_demo_plan` and `_prereq_for` delegate to the planner's
  deterministic plan/prereq for fleet kinds, so the UI's intake card
  matches the actual run shape. Don't drift these.
