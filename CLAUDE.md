# CLAUDE.md — Rova project orchestration rules

**Rewritten:** 2026-05-01 — replaces the post-pivot v2 guide.

## Read this first

1. `NORTH-STAR.md` at repo root — single source of truth. Read end-to-end before anything else.
2. This file (orchestration rules).
3. `agent-workspace/00-plan/00-rova-v3-vision.md` only if you need executive depth — never source of truth.

## Hard rules

- Never re-architect. Phase plan in NORTH-STAR is the truth.
- Never add a new ADR without explicit user permission. ADRs 035–038 are reference and stay DRAFT.
- Reuse mature OSS where it fits.
- Burn dead code inline as new structure lands. No separate "cleanup phase."
- Single-tenant per Rova instance.
- Read `.rova/runbooks/<task>.md` and grep `.rova/learnings.jsonl` before any operation that has burned us before (server start, migrations, e2e flows, complex debugging). Append your observation when done.
- Stuck-loop guard: if the same (action, error) hits 3+ times in one session, stop, log to `.rova/learnings.jsonl`, surface to orchestrator.

## Subagent routing (project-level)

- `rova-implementer` — for any substantive code or doc edit. Pre-anchored on NORTH-STAR.
- `rova-debugger` — for diagnosing real bugs. Pre-anchored on NORTH-STAR.
- Use the global agents (`architect`, `reviewer`, `validator`, `Explore`) per `~/.claude/CLAUDE.md` when shape matches.

The other agents in `.claude/agents/` (`rova-planner`, `rova-haiku-scout`, `rova-security`) are pre-pivot scaffolding — do not route to them until they are rewritten.

## Running locally

- Stack: Postgres + Redis + Inngest + LiteLLM + Langfuse + Playwright + Envoy. Compose: `docker-compose.yml`.
- Env: `.env.example` for reference; real keys in `.env` / `.env.local` (gitignored). At minimum, set `ANTHROPIC_API_KEY`.
- Bring up the stack: `./scripts/dev-up.sh`.
- Full smoke goal end-to-end: `./scripts/run-user-flow.sh`.
- Python runtime tests: `cd rova-agent && uv run pytest -q`.
- Frontend dev server: `cd app && npm run dev`.
- Frontend build / lint check: `cd app && npm run build`, `npm run lint`.

## What's superseded

- `agent-workspace-archive-2026-04-25/` — pre-pivot Zernio era. Do not read for guidance.
- `agent-workspace/00-plan/10-architecture-v2.md` — superseded; kept for diff history only.
- `app/src/app/jobright/`, `app/src/app/creator/`, `app/src/app/goalrunner/` — pre-pivot UI tabs; pending burn in Phase 0.
- `app/extension-chrome/` — pre-pivot Chrome extension; pending burn in Phase 0.
- ADRs 035–038 — DRAFT reference; do not cite as source of truth.
- `PRINCIPLES.md` — pre-pivot; §4 attribution rule is still load-bearing, the rest is historical.

## Per-session ritual

0. Before any risky operation, read `.rova/runbooks/<task>.md` if present and grep `.rova/learnings.jsonl` for matching `task_kind`.
1. Read `NORTH-STAR.md` §Phase tracker. Know which phase is in progress.
2. Spawn `rova-implementer` or `rova-debugger` for substantive work. They re-anchor automatically.
3. Update `NORTH-STAR.md` §Phase tracker after every shipped slice. One commit per update.
