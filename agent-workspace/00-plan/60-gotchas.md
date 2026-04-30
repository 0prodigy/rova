# 60 — Gotchas / Known Issues

> Read this doc before starting a new wave or debugging anything. Each entry
> has been hit by ≥1 agent and is non-obvious. If you discover a non-obvious
> fix while working (esp. infra/env/migration/Inngest/Supabase), append a
> new entry in your final commit so the next wave doesn't relearn it.

## BYOK / pgcrypto search_path (Wave 2, fixed in migration 004)

The SECURITY DEFINER functions `set_user_llm_key`, `get_user_llm_key`, `touch_user_llm_key_used` were created with `SET search_path TO 'public', 'pg_catalog'`. On Supabase, `pgcrypto` lives in the `extensions` schema, so calls fail with `function pgp_sym_encrypt(text, text) does not exist`. Migration `20260501030000_004_byok_search_path_fix.sql` adds `extensions` to each function's search_path. Apply this whenever you create new SECURITY DEFINER fns that use pgcrypto.

## Auth in headless / programmatic test sessions

Magic-link auth doesn't survive the `supabase.co → localhost:3000` redirect when the project's allowed Redirect URLs only include the bare origin (not `/auth/callback`). For programmatic-test sessions, prefer service-role programmatic seed of session cookies, or use the password-grant `/auth/v1/token?grant_type=password` flow with a known test user. Don't try to fix this with magic links unless you also extend the allow-list.

## Inngest silent-failure semantics

If a `goal.activated` run fails (e.g. LLM 401 → `step_errored`), the `agent_runs` row stays at the last heartbeat'd `current_node` and `last_error` stays empty unless the handler explicitly writes it. Inspect `/v1/events/<event_id>/runs` on Inngest dev API for the real error. Don't trust the DB row alone when debugging.

## BYOK provider selection (anthropic ↔ openai)

`_model_for(provider, role)` in `rova-agent/src/rova_agent/byok.py` already maps both:
- `anthropic` → `claude-sonnet-4-5-20250929` / `claude-haiku-4-5-20251001`
- `openai` → `gpt-4o` / `gpt-4o-mini`

System supports either; the row's `provider` column drives selection per call. One key per user (unique on `user_id`); switching providers replaces the row. Don't add multi-provider-per-user complexity unless requested.

## Fleet goal-kind run-to-completion gap (Wave 2) — RESOLVED 2026-04-30

Closed by commit "W2-T2 fix: portal_scan completes via card-emit + researcher BYOK route". Two residual issues after the prior debugger pass on `creator_compose`: (1) `portal_scan` n3 called `profile_match` with a state-derived `{user_id, resume_id, scan_results}` arg dict, but the tool expects `{resume, jd, weights}` — schema mismatch killed the run; the deterministic plan now drops inline scoring (real scoring lives in W2-T3's background `rova/career.match_scoring` workflow) and n3 emits a `hitl_composer` card titled "Top jobs from your scan" listing the top-N results. (2) `Researcher._run_react` constructed a `ChatOpenAI` against `LITELLM_BASE_URL` unconditionally, so on bare-metal critic-appended researcher nodes died with `httpx.ConnectError` to the absent litellm container — it now routes through BYOK (mirroring `llm_chat()`'s pattern) when the user has a key, falling back to LiteLLM only when none is set. Both `creator_compose` and `portal_scan` now reach `awaiting_human` with real LLM-composed approval cards on cloud Supabase. Note: residual `httpx.ConnectError` lines in `/tmp/rova-agent.log` come from `post_compose` / `brand_voice_match` tools whose pydantic args_schema does not include `run_id`/`user_id`, so the executor doesn't inject them and `llm_chat` falls back to anon → BYOK skip → LiteLLM. Out of scope here; tracked separately.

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

## Fleet goal-kind run loop — three gotchas resolved (W2-T2 fix, 2026-04-30)

When the deterministic-plan path was wired in commit `00ed4fc`, three latent
issues caused fleet runs to loop forever and never write `agent_observations`:

1. **Event data dropped `goal_kind`.** `routes/goals.py` emitted
   `rova/goal.activated` with `params=req.required_values` only. The
   `_drive_real_graph` handler reads `params.get("goal_kind")`, which
   silently fell back to `"other"` and bypassed the deterministic shortcut
   in `Planner.run`. Now: `params={"goal_kind", "required_values"}`. If you
   add a new field on the `start` request, it must be threaded through
   `params` too — there's no contract type guarding it.

2. **Researcher's ReAct loop is hard-bound to LiteLLM proxy.**
   `agents/researcher.py:_run_react` instantiates `langchain_openai.ChatOpenAI`
   pointed at `LITELLM_BASE_URL` (defaults to `http://litellm:4000`). On
   bare-metal stacks where the litellm container isn't running, every
   researcher call dies with `httpx.ConnectError: nodename nor servname
   provided`. The fix is to honor `node.tool` when set (deterministic plans
   always set it) and call the tool directly via `executor_args.build_args`
   + the registry, skipping the ReAct loop. **Open issue**: critic-appended
   research nodes have no `tool` field and still hit `_run_react`. Long-term
   fix is to make `_run_react` BYOK-aware (re-route to the user's actual
   provider when `PG_CRYPT_KEY` is set + a key exists).

3. **Observer LLM penalizes empty-by-design tool results as `partial`.**
   When `memory_search` or `swipe_match` returns `[]` for a fresh user, the
   classifier rationalizes "findings insufficient" and trips the regression
   threshold (2 partials → critic). The fix is a heuristic short-circuit in
   `Observer._classify`: when `node.get("tool")` is set (deterministic plan
   marker) AND `outcome.ok=True`, mark `done` without an LLM call. The LLM
   judgment still runs for non-deterministic plans where tool selection
   was an LLM decision and intent satisfaction matters.

## Bare-metal env loading: `set -a && source .env`

The `Settings` model uses `pydantic-settings` with `env_file=(".env",
".env.local")`, but **only fields declared on the model** are loaded.
`OPENAI_API_KEY` is referenced by `embeddings.py` via `os.getenv` — if the
shell that launches uvicorn doesn't export it, `memory_search` and
`swipe_match` log `embed_failed`. Always launch via:
```
cd rova-agent && set -a && source .env && source .env.local && set +a && \
  PYTHONPATH=src .venv/bin/uvicorn rova_agent.main:app ...
```
The Makefile/dev-up scripts do this; only matters when restarting uvicorn
manually. If you see `memory_search.embed_failed` after a restart, your
shell didn't export the .env vars.

## Heartbeat cron doesn't sync `agent_runs.status`

`workflows/heartbeat_cron.py:_heartbeat_run` updates `current_node`,
`current_step`, `current_thought`, `wait_reason` but **not** `status`. So
when LangGraph terminates at a HITL interrupt (`status="awaiting_human"`
returned from `goal_activated.tick_done`), the `agent_runs.status` column
stays `"running"` until the next graph tick (which won't happen until the
user resumes). The Inngest event log is authoritative; the DB row can lag.
Fixup ticket: project the canonical state.status from the LangGraph
checkpointer onto the `agent_runs.status` column on every heartbeat tick.
