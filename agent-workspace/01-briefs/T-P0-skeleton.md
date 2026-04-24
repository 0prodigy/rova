# Brief — T-P0: Capability-free core stack skeleton

**Ticket ID:** T-P0
**Wave:** P0 (foundation, blocks all other waves)
**Agent type:** `rova-implementer` (sonnet)
**Depends on:** ADR-020, ADR-022, ADR-024, ADR-026, ADR-028, ADR-030, ADR-031
**Complexity:** L (large, but bounded — estimated 3–5 sessions with retry-escalation as needed)
**Reference playbooks:** [`06-playbooks/supabase-migrations.md`](../06-playbooks/supabase-migrations.md)

## Goal
Deliver a fresh-clone-to-green-E2E skeleton of the Rova core stack on a developer laptop, conforming to ADR-030 deployment doctrine and the core-path invariant. After this ticket lands, any other wave can extend the skeleton without re-litigating infra. **No product features in this ticket** — it's the runnable foundation.

## Scope (functional done-criteria)

After this ticket, on a clean clone with just an `.env.local` containing an LLM API key, running `./scripts/run-user-flow.sh` must:
1. Build every deployable image green.
2. Bring up the core-OSS docker-compose stack.
3. Apply all migrations (`infra/supabase/migrations/`) against the local Supabase.
4. Hit `/health` on every service and get 200.
5. Drive one end-to-end "smoke goal" through the LangGraph engine (details below).
6. Tear down cleanly.

The smoke goal is not a product feature — it's a 3-node LangGraph that: (a) receives a POST to `/goal`, (b) calls the LLM via LiteLLM once to echo a greeting, (c) writes a single `agent_observations` row, (d) marks `agent_runs.status='complete'`. Good enough to prove every piece of the stack is wired.

## What lands in this ticket

### 1. Repo root artifacts (new)
- `docker-compose.yml` — core-OSS stack per ADR-030 §3. Pinned image tags. Services: `postgres` (with pgvector), `redis`, `inngest-dev`, `litellm`, `langfuse-web` + `langfuse-worker` + `langfuse-clickhouse` (follow Langfuse v3 self-host architecture), `playwright-worker`, `envoy-egress`, `otel-collector`, `rova-agent` (FastAPI), `rova-web` (Next.js). Each with healthcheck.
- `docker-compose.optional.yml` — placeholder with comments only for E2B / Modal / Browserbase / ComfyUI GPU profile. No active services in this ticket.
- `scripts/build.sh` — `docker buildx build --load` per service. Pinned base tags. Fails on warnings.
- `scripts/run-user-flow.sh` — brings up compose, runs migrations, polls healthchecks, runs the smoke-goal E2E, tears down. Exits green or red. No hidden sleeps — poll with timeouts.
- `scripts/dev-up.sh` / `scripts/dev-down.sh` — convenience for developer workflow.
- `scripts/seed-test-user.sh` — deterministic SQL seed for the smoke-goal test user.
- `.env.example` — every env var the stack reads, with defaults or comments. Must include: `ANTHROPIC_API_KEY` (or any one of the 3 supported LLM providers), Supabase URL/keys, LiteLLM master key, Langfuse keys, `NEXT_PUBLIC_APP_URL`. Must NOT require any paid-vendor key.
- `.github/workflows/user-flow.yml` — GitHub Actions runs `scripts/run-user-flow.sh` on every PR. Red blocks merge.
- `DEPLOY.md` at repo root — one page summarising P0: what ships, how to run, prod target options.

### 2. `infra/litellm/config.yaml` (new)
LiteLLM router config per ADR-024 with the three roles (`rova-plan`, `rova-exec`, `rova-classify`). Role `rova-plan` → Anthropic Opus → OpenAI GPT-4.1 → Google Gemini 2.5 Pro. Role `rova-exec` → Sonnet → GPT-4.1-mini → Gemini 2.0 Flash. Role `rova-classify` → Haiku → Gemini 2.0 Flash. Use `${ENV_VAR}` expansion so only keys the user has configured are active — if only Anthropic is set, role resolution should still pick Anthropic and skip unconfigured fallbacks. Header validation middleware enforces `x-rova-run-id`, `x-rova-user-id`, `x-rova-role`. Langfuse callback enabled.

### 3. `infra/otel-collector/config.yaml` (new)
OTel collector receiving OTLP from Next.js + FastAPI + LiteLLM. Export to Langfuse OTLP endpoint (Langfuse v3 supports OTLP ingest).

### 4. `infra/envoy/egress.yaml` (new)
Envoy config with deny-all default + allow-list driven by env var. For P0, allow-list is `litellm`, `postgres`, `redis`, and `langfuse-web` — enough for the smoke goal. ADR-022 §1 specifies per-run allow-list overrides; that's a later ticket.

### 5. Migrations
- The repo already has `infra/supabase/migrations/` with pivot-era migrations **005–022** (brief's earlier "005–015" note was stale — corrected 2026-04-25 per implementer Q1). Legacy 001–004 live at `app/src/lib/migrations/` (see playbook). This ticket does NOT re-author any of 005–022 — they are all valid post-pivot content (billing, platform waitlist, goals redesign, engine wiring, approval queue, questions, media assets).
- **New migration this ticket (T-P0-obs-extension):** adds the 6 columns to `agent_runs` per ADR-028 (`current_node_id`, `current_thought`, `wait_reason` enum, `wait_ref`, `next_tick_at`, `goal_metric jsonb`). Plus `agent_runs.prereq_spec jsonb` per ADR-031. **Numbered `023_agent_runs_obs_extension.sql`.**
- **New migration (T-P0-zernio-rip):** drops `profiles.zernio_api_key` column; truncates any Zernio-sourced `social_accounts` rows. Per ADR-021. **Numbered `024_zernio_rip.sql`.**
- **New migration (T-P0-langgraph-checkpointer):** creates `langgraph.checkpoints` and `langgraph.checkpoint_writes` tables per LangGraph Postgres checkpointer spec. **Numbered `025_langgraph_checkpointer.sql`.**

### 6. `rova-agent/` framework swap (Agno → LangGraph)
Existing `rova-agent/pyproject.toml` is built against Agno 2.5 (old ADR-001, now superseded by ADR-020). This ticket:
- Swaps `agno` dependency for **`langgraph>=1.0,<2.0`** and **`deepagents==0.5.3`** (pin, re-check upstream weekly).
- Removes `openlit` and `modal` from required deps (modal moves to optional extras).
- Adds `langgraph-checkpoint-postgres` for durable checkpointer.
- Keeps `fastapi`, `inngest`, `supabase`, `langfuse`, OTel deps, `asyncpg` + `psycopg` (session-pooler compatible).
- Rewrites `rova_agent/main.py` to: mount FastAPI, mount Inngest durable-functions router, expose `/health`, expose `/goal` (POST) that triggers an `inngest.event` "goal.submitted" which fans into a LangGraph execution.
- Rewrites `rova_agent/workflows/` to contain ONE workflow for this ticket: `smoke_goal.py` — 3-node LangGraph (`plan → llm_call → record_outcome`) with a Postgres checkpointer. No prereq_spec / intake / approval interrupts yet; those land in P1.
- Every LLM call inside the graph goes through LiteLLM via the OpenAI-compatible client with headers `x-rova-run-id`, `x-rova-user-id`, `x-rova-role=rova-exec`.
- Deletes the entire `rova_agent/adapters/providers/*_zernio.py` and related Zernio code. Per ADR-021.
- Deletes Agno-specific code paths (agents/, memory/ built on Agno). These reappear in P2+ ticket on LangGraph-native memory.
- All existing tests for Agno-based code are deleted or ported; new test `tests/test_smoke_goal.py` exercises the graph against a test LiteLLM stub.

### 7. `app/` changes (minimal — full UI rebuild is P2 per user directive)
- Delete `app/src/app/api/zernio/**`, `app/src/lib/zernio.ts`, `app/src/hooks/useZernio.ts`. Per ADR-021.
- Delete `app/src/app/api/accounts/sync` Zernio sync route; keep `app/src/app/api/accounts/` generic CRUD.
- Delete Zernio UI tiles from accounts page + settings page (Zernio API-key card).
- Add `app/src/lib/litellm.ts` — thin wrapper that calls the LiteLLM proxy (OpenAI-compatible) with required headers. Used by server routes that need LLM.
- Add `/api/health` route returning `{status: "ok", version: "<git-sha>"}`.
- Do NOT do UI polish or design work in this ticket — the UI is being rebuilt in P2 with the Claude design skill.
- `NEXT_PUBLIC_ROVA_DEV_PREVIEW` flag kept; default 0.

### 8. CI (`.github/workflows/user-flow.yml`)
- Triggers on PR.
- Runs `./scripts/run-user-flow.sh` inside a self-contained job (no Supabase cloud — uses local `supabase start`).
- Caches Docker buildx layers.
- Exit green = merge-eligible.

### 9. Repo root doc updates
- Update `README.md` (root) with: one-page Rova intro + `./scripts/run-user-flow.sh` quickstart + link to `agent-workspace/00-plan/10-architecture-v2.md`.
- `CLAUDE.md` annotation: add "Post-pivot: see agent-workspace/00-plan/10-architecture-v2.md; pre-pivot content applies to `app/` only until UI rebuild P2".

## Non-goals (do not do in this ticket)
- No operator UI work.
- No real goal implementation — the smoke goal is infra-only.
- No intake/prereq/approval interrupts.
- No skill registry tables (P2).
- No memory (P3).
- No billing (P4).
- No platform adapters (P5).
- No UI redesign (P2).
- No optional GPU / E2B / Modal services enabled.

## Shared contract (exact, do not deviate)

### Migration numbers
`023_agent_runs_obs_extension.sql`, `024_zernio_rip.sql`, `025_langgraph_checkpointer.sql`.
(Updated 2026-04-25 from 016/017/018 after Q1 revealed collision with existing post-pivot migrations 016–022.)

### HTTP endpoints
- `POST /goal` (rova-agent FastAPI) — `{user_id, prompt}` → `{run_id}`. Triggers Inngest event.
- `GET /health` (every service) → `{status: "ok"}`.
- `POST /api/goal` (Next.js) — same as FastAPI but proxies through auth. Used by smoke test.

### Env vars (new)
`LITELLM_BASE_URL` (default `http://litellm:4000`), `LITELLM_MASTER_KEY`, `LANGFUSE_HOST` (default `http://langfuse-web:3000`), `LANGFUSE_PUBLIC_KEY`, `LANGFUSE_SECRET_KEY`, `OTEL_EXPORTER_OTLP_ENDPOINT` (default `http://otel-collector:4317`), `ROVA_ENV=local`.

### Agent-runs columns added
`current_node_id text`, `current_thought text`, `wait_reason agent_wait_reason`, `wait_ref uuid`, `next_tick_at timestamptz`, `goal_metric jsonb`, `prereq_spec jsonb`. New enum `agent_wait_reason = ('intake','prereq_fix','approval','replan_confirm','scheduled','none')`.

## Done criteria (checkbox table for `done.md`)
- [ ] Fresh clone + `.env.local` with only an LLM API key → `./scripts/run-user-flow.sh` exits 0.
- [ ] `docker compose ps` shows all core services healthy.
- [ ] `supabase db push --linked` (or local `supabase db reset`) applies migrations 023–025 without drift.
- [ ] `curl http://localhost:8000/health` → 200 on rova-agent.
- [ ] `curl http://localhost:3000/api/health` → 200 on rova-web.
- [ ] `curl http://localhost:4000/health` → 200 on LiteLLM.
- [ ] `POST /goal` with smoke prompt creates an `agent_runs` row, runs 3-node LangGraph, writes 1 `agent_observations` row, marks run complete. Visible in Langfuse UI.
- [ ] Langfuse trace shows the LiteLLM call with `x-rova-run-id` tag.
- [ ] `npm run build` + `npm run lint` pass in `app/`.
- [ ] `pytest` passes in `rova-agent/`.
- [ ] GitHub Actions `.github/workflows/user-flow.yml` green on a test PR.
- [ ] Zernio code deleted: `grep -r "zernio\|Zernio\|ZERNIO" --include="*.ts" --include="*.tsx" --include="*.py" --include="*.sql" --include="*.yml" .` returns only `agent-workspace-archive-*/` hits (archive untouched).
- [ ] `rova-agent` has no `agno` import anywhere.
- [ ] `VERSIONS.md` records latest stable versions for LangGraph, deepagents, LiteLLM, Langfuse, Playwright image, Inngest.

## Expected stuck-points (pre-warn)
1. Langfuse v3 self-host is fiddly (ClickHouse dep). If the implementer hits a 3rd failure here, stop and return control — planner will write a `langfuse-self-host.md` playbook.
2. Supabase local + remote migration drift — already covered by the Supabase playbook, follow it.
3. LangGraph Postgres checkpointer schema — if the implementer has trouble, the upstream has a reference SQL in `langgraph-checkpoint-postgres`; copy it, don't invent.
4. LiteLLM + Langfuse callback wiring — config layout changes between minor versions; verify against latest docs, pin version, and if stuck, return control for a playbook.

## Planner commitments
- I (planner) will author any playbooks needed on 3rd-failure escalation.
- I will review the diff + re-run `scripts/run-user-flow.sh` on a clean clone before signing off.
- I will NOT accept a "works on my machine" — green CI is the bar.

## References
- ADRs 020, 021, 022, 024, 026, 028, 030, 031
- `agent-workspace/00-plan/10-architecture-v2.md`
- `agent-workspace/05-research/engines-live-recheck-2026-04-25.md`
- `agent-workspace/05-research/control-data-plane-and-billing.md`
- `agent-workspace/06-playbooks/supabase-migrations.md`
