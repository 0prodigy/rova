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

## Last updated

2026-05-02
