# Rova P1 v3 — Waves D + E + F + G + B7 Conclusion (2026-04-25)

## What landed on `feat/T-P1v3-D-thru-G`

| Wave | Status |
|------|--------|
| **D1–D4** Self-PR loop | ✅ Coder agent (`agents/coder.py`) drafts BaseTool + pytest, runs pytest, commits to `auto/skill-*` branch, opens PR (skipped without `GITHUB_TOKEN`). Stuck-after-3-attempts writes `coder-stuck-{id}.md`. Inngest handler `inngest_handlers/skill_requested.py` consumes `rova/skill.request`. Hot-reload endpoint `POST /admin/tools/reload` (service-role gated). |
| **E1–E3** Backend goals API | ✅ `routes/goals.py` exposes `POST /api/goals/intake` (heuristic classifier → prereq_spec + accelerators), `POST /api/goals/start` (creates `agent_runs` row + emits `rova/goal.activated`), `GET /api/goals/{id}`, `GET /api/goals/{id}/plan`, `GET /api/goals/{id}/steps`. Wired into FastAPI app. |
| **E4** Gap fixes | ✅ Pre-existing INNGEST_SIGNING_KEY health failure fixed (Wave C). |
| **F1** Strip pre-pivot | ✅ Already landed in prior session — kept routes (goals, agent, approvals, action-center, settings) intact. |
| **F2** Career intake UI | ✅ `/goalrunner/career/new` with resume / target_roles / geography / weekly_budget. |
| **F3** Social intake UI | ✅ `/goalrunner/social/new` with platform default LinkedIn + niche + cadence. |
| **F4** Plan view | ✅ `/goalrunner/goals/[id]/plan` DAG list with status colors + 5s polling. |
| **F5** Cards UI | ✅ `/goalrunner/goals/[id]/cards` with copy-to-clipboard + I-did-it/Skip/Reject + 5s polling. |
| **F6** Run detail | ✅ `/goalrunner/goals/[id]` summary + step timeline. |
| **F7** Library | ✅ `/goalrunner/library` skills + tools tabs. |
| Personal intake (bonus) | ✅ `/goalrunner/personal/new` for Tokyo/itinerary goal. |
| Landing page | ✅ `/goalrunner` 3-card chooser. |
| **G1** UI smoke spec | ✅ `app/e2e/goalrunner/landing.spec.ts` (5 specs covering landing + 3 intakes + library). |
| **B7 + D5** Security review | ✅ `agent-workspace/02-outputs/security-2026-04-25-B7-D-final.md` — 10 findings, 8 pass, 2 conditional (Coder sandbox in P2; multi-tenant ownership check in Wave H1). |

## API proxies added in `app/`

All wrap `supabase.auth.getUser()` and forward to rova-agent:
- `POST /api/goals/intake`
- `POST /api/goals/start` (injects user_id from session)
- `GET /api/goals/[id]`
- `GET /api/goals/[id]/plan`
- `GET /api/goals/[id]/cards`
- `POST /api/goals/[id]/cards/[card_id]/confirm`
- `GET /api/goals/[id]/steps`
- `GET /api/skills` (forces `user_id` from session)

## Migrations

Cumulative across all waves on hosted Supabase:
- 030 (`copy_paste_card` enum) ✅
- 030b (card columns + 3 CHECKs + index) ✅
- 031 (`skill_library.status` + `scope` + index) ✅

Re-applied: idempotent (NOTICE only, no errors).

`scripts/db/apply-local-migrations.sh` now supports `CONTINUE_ON_ERROR=1` for
legacy drift; the hosted DB is up to date and reapplications are tolerant.

## Test status

- `cd rova-agent && uv run pytest -q` → **173 passed, 0 failed**
  - 98 pre-existing
  - 51 Wave C (agents + cards/skills routes)
  - 11 Wave D (Coder + admin reload + skill_requested handler)
  - 10 Wave E (goals routes + classifier)
  - 3 misc
- `cd app && npm run build` → exit 0 (all `/goalrunner/*` routes compile)
- `app/e2e/goalrunner/landing.spec.ts` — 5 Playwright specs (run-on-demand
  with `cd app && npx playwright test`).

## Architectural decisions

- **ADR-034** (vector dim + migration doctrine) authored in Wave C.
- **No Prisma** — confirmed JS/TS-only conflict with Python/asyncpg path.
- **Coder (Wave D) deferred sandbox** — running pytest outside Docker is
  acceptable for v1 (HITL-gated, branch-only) but **must** move into
  DockerSandbox before P2 multi-tenant GA. Documented in security review S1.

## What did NOT land (intentionally deferred to P2)

- Coder pytest sandbox isolation (S1 in security review)
- Cross-user run-ownership check in rova-agent goal routes (S5)
- Live LiteLLM verification with Gemini + Anthropic keys (placeholders)
- Auto-promotion of `skill_library` rows to `cross_user_skills` (PII scrub +
  moderator LLM gate) — Learner only generates, never promotes
- UI-driven full e2e against running rova-agent backend (G1 spec is
  structural only; backend e2e covered by Wave E1/E2/E3 backend tests
  with mocked LLMs)
- Real `git_push` + `gh pr create` from Coder when no `GITHUB_TOKEN`
  (returns `pr_skipped_reason`)

## Next session (if any)

1. Wire `goal.activated` consumer to actually invoke `build_real_graph()`
   (currently the run lands in DB but the graph doesn't auto-execute on
   activation — Inngest function body is the missing glue).
2. Live-LLM smoke for E1/E2/E3 (one career goal, one social goal, one
   personal goal) with cost capture.
3. Add S1 sandbox + S5 ownership check for multi-tenant readiness.
4. Replace prompt-keyword heuristic in `_classify` with the planner-LLM
   classification (currently runs locally without an LLM call to keep the
   intake route fast; LLM classification can be a follow-up call).
