# Runbook — server-start

## When to use this runbook

Any task that needs the canonical Rova OSS stack (Postgres, Redis, Inngest, LiteLLM, Langfuse, Playwright, Envoy) running locally. `task_kind: server-start`.

## Known good path

`make up` brings the canonical Docker stack up via `scripts/dev-up.sh`.

## Known failure modes & fixes

- **Worktree has no `.env.local` → `dev-up.sh` exits 1.** `scripts/dev-up.sh` requires `${REPO_ROOT}/.env.local`; if absent it copies `.env.example` and aborts asking you to fill it in. In a fresh worktree, hand-build `.env.local` sourcing `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` from the parent repo's `.env.local`. Pin `LITELLM_MASTER_KEY=sk-rova-local-master` (not the parent repo's custom value) so the Makefile `health` round-trip — which hardcodes `Authorization: Bearer sk-rova-local-master` — passes. Do NOT copy `DATABASE_URL` from the parent (transaction-pooler trap, see migration runbook).
- **Host-side scripts cannot reach LiteLLM via `http://litellm:4000`.** `Settings.LITELLM_BASE_URL` defaults to the docker-network hostname. Scripts running on the host (e.g. `scripts/seo-audit.py`) need an override in the worktree's `.env`: `LITELLM_BASE_URL=http://localhost:4000` and `LITELLM_MASTER_KEY=sk-rova-local-master` (must match the value compose was started with). The `seo-audit.py` bootstrap reads `.env`, not `.env.local`.
- **Standalone `inngest` CLI on the host steals port 8288 → `make up` fails with "address already in use".** Phase 0 doesn't need Inngest (synchronous CLI shape). Bring up only what you need, e.g. `docker compose --env-file .env.local up -d redis litellm`. Don't kill the host inngest blindly — the user may be using it elsewhere; surface and ask.
- **`make health` round-trip line `✗ rova-classify` despite all six service rows green.** Master-key mismatch between compose (`LITELLM_MASTER_KEY` env var) and the Makefile probe (hardcoded `sk-rova-local-master`). Either start compose with the canonical value or update the Makefile probe — but the canonical value is the path of least surprise.

## Cloud Supabase wiring

When pointing the worktree at a hosted Supabase project (Phase 1 onward):

- **Pooler DSN format.** `postgresql://postgres.<project_ref>:<password>@aws-1-ap-northeast-1.pooler.supabase.com:6543/postgres` — substitute your pool region. The legacy `db.<project_ref>.supabase.co:5432` direct hostname does **not** resolve for newly-provisioned projects; use the pooler. Two ports: `:6543` is the transaction pooler (PgBouncer transaction-mode), `:5432` is the session pooler. Settings validator `must_not_be_transaction_pooler` (`rova-agent/src/rova_agent/settings.py`) rejects `:6543` because asyncpg prepared statements + the LangGraph checkpointer break under transaction pooling. **Use `:5432` (session pooler) for the Python runtime; `:6543` is fine for one-shot `psql` and the JS/PostgREST stack.** When `.env` is pinned at `:6543` for the JS layer, override at the shell for Python invocations: `DATABASE_URL=$(echo "$DATABASE_URL" | sed 's/:6543/:5432/') python scripts/seo-audit.py …`.
- **PostgREST schema exposure.** New schemas (e.g. `ext_seo_auditor`) are NOT served by PostgREST until the project's `db_schema` config lists them. Set via Supabase Management API: `PATCH https://api.supabase.com/v1/projects/<project_ref>/postgrest` with `Authorization: Bearer sbp_<personal_access_token>` and JSON body `{"db_schema": "public, graphql_public, ext_seo_auditor"}`. The Dashboard "API Settings → Exposed schemas" toggle is reportedly flaky about persistence; the Management API endpoint is the canonical fix.
- **`supabase db query --linked` chokes on inline SQL `--` comments** because the CLI parses `--` as a flag delimiter. For migrations with comments, pass via `--file <path>` (not as a positional argument) or pipe over stdin. Don't strip the comments from the migration just to satisfy the CLI.
- **Service role vs anon key.** `SUPABASE_SERVICE_ROLE_KEY` bypasses RLS — server-side only, never expose to the browser; route via API/server components. The anon key is safe under `NEXT_PUBLIC_*` and ships to clients (subject to RLS policies).
- **Don't commit secrets.** PAT (`sbp_*`), DB password, and service-role key never land in git. `.env*` and `app/.env*` are in `.gitignore` — verify before each commit.

## Last updated

2026-05-02
