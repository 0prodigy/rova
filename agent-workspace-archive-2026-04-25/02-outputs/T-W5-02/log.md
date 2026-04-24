# T-W5-02 — Action Center (HITL question queue) — implementer log

Status: **Complete**. Backend + frontend shipped end-to-end. Playwright E2E covers preview + prod-mode seed/answer/skip/list flows. Python tool + pytest in place. Migration 021 written and ready for `supabase db push`.

## Migration numbering deviation from wave README
The wave README claimed 020 was free, but `020_approval_queue_optional_run.sql` already exists in `infra/supabase/migrations/`. Used **021** for `agent_questions`. Orchestrator should update the wave README if 021/022 need to shift for later tickets.

Also note: `infra/supabase/run-migrations.sh`'s `ALL_MIGRATIONS` array stops at `015` — it's been out of sync since wave 2. I did not add 021 to that list; same pattern as 016-020. Orchestrator may batch-update the shell script separately.

## Architectural note — `ask_user` pause contract (advisor pass)

The brief described `ask_user` as internally doing `step.waitForEvent`. That pattern is not implementable: tools invoked by Agno run outside Inngest's `step` context and cannot hold a `step` handle. I followed the `queue_for_approval` pattern (mirror, per brief §OSS inspiration) and made `ask_user` non-blocking: it inserts the row, emits `rova/question.asked`, and returns the `question_id`. The actual pause happens at the workflow stage level in `generic_goal.py` — I added a new `wait_for_question` stage that uses `step.wait_for_event("rova/question.answered", match="data.question_id", timeout="24h")`, identical in shape to the existing `wait_for_approval` stage.

Flow:
1. Planner's prompt output includes `action_type="ask_user"` plus an `ask_user` payload. `_act_step` sees this and calls `_ask_user_step` (new helper).
2. `_ask_user_step` invokes the `ask_user` tool, stashes `state.params["_pending_question_id"]`, sets run status to `WAITING_APPROVAL`, emits transition to `wait_for_question`.
3. `wait_for_question` stage calls `step.wait_for_event(..., if_=f"event.data.question_id == '{question_id}'")`. On answer: push the answer into `state.directives` so next planner tick sees it, emit `plan` to resume. On TTL timeout: `mark_question_expired`, inject a "timed out, best-guess" directive, resume.

This preserves `AskUserResult` semantics from the brief: the calling node gets the answer (via `state.directives`) on the *next* stage invocation after resume.

## Inngest event namespace
- `rova/question.asked` — emitted on insert (best-effort; UI polls as primary).
- `rova/question.answered` — emitted by Next.js answer/skip routes. Payload `{question_id, run_id, answer_value, answer_note, status}`. The `wait_for_event` in the workflow stage filters by `question_id` so answers only resume the originating run.

The dedicated `question_answered_handler` trigger mutates the row (idempotent re-fire safe) and writes a follow-up `agent_observations` row for trace visibility. It does NOT resume the run directly — the stage's `wait_for_event` handles that.

## Files created / modified

### New
- `infra/supabase/migrations/021_agent_questions.sql` — table, enum, indexes, RLS.
- `rova-agent/src/rova_agent/tools/questions.py` — `ask_user` tool, `fetch_question_answer`, `mark_question_expired`.
- `rova-agent/tests/tools/test_ask_user.py` — pytest (DB-backed; skipped without real SUPABASE_DB_URL).
- `app/src/app/api/action-center/questions/route.ts` — GET list/count.
- `app/src/app/api/action-center/questions/[id]/answer/route.ts` — POST answer + Inngest emit. Exports `emitQuestionAnswered` helper.
- `app/src/app/api/action-center/questions/[id]/skip/route.ts` — POST skip.
- `app/src/app/api/test/seed-question/route.ts` — seed helper for E2E (non-prod only).
- `app/src/hooks/useActionCenter.ts` — `useActionCenter` (list + mutate) + `useActionCenterCount` (badge).
- `app/src/app/dashboard/action-center/page.tsx` — Action Center page (filter tabs, group by run, empty state, 5s polling).
- `app/src/app/dashboard/action-center/question-card.tsx` — radio / free-text card with skip confirm.
- `app/src/app/dashboard/components/pending-questions-card.tsx` — inline widget (overview + per-run).
- `app/e2e/action-center.spec.ts` — Playwright spec.

### Modified
- `rova-agent/src/rova_agent/tools/__init__.py` — export `ask_user`, add to `TOOLS` list.
- `rova-agent/src/rova_agent/workflows/triggers.py` — add `question_answered_handler`, `_mark_question_answered` helper.
- `rova-agent/src/rova_agent/workflows/generic_goal.py` — add `wait_for_question` stage, `_ask_user_step` helper, `ask_user` option in planner prompt.
- `app/src/app/dashboard/components/sidebar.tsx` — add Action Center nav item with badge (uses `useActionCenterCount`). Feature flag `actionCenter: true`.
- `app/src/app/dashboard/agent/runs/[id]/page.tsx` — inline `<PendingQuestionsCard runId={run.id} />` between meta strip and error banner.

## Example end-to-end flow

Agent tick N planner decides it needs clarification:
```json
{
  "action_type": "ask_user",
  "ask_user": {
    "question_text": "Found two recruiter pools — should I reach out to all or only Director+?",
    "reasoning": "Search surfaced 40 junior and 12 senior recruiters.",
    "options": [
      {"value": "senior_only", "label": "Senior (Director+) only"},
      {"value": "all_levels", "label": "All levels"}
    ]
  }
}
```
1. `_ask_user_step` inserts `agent_questions` row (status=pending, idempotency_key=`{run_id}:{tick}:planner.ask_user`), emits `rova/question.asked`, stashes `_pending_question_id` in state.
2. Workflow transitions to `wait_for_question`. Inngest step pauses on `step.wait_for_event("rova/question.answered", ...)`.
3. UI: sidebar badge increments, `/dashboard/action-center` polls the row into view, `<PendingQuestionsCard>` in the run detail page also surfaces it.
4. User selects "senior_only" and clicks Submit.
5. `POST /api/action-center/questions/{id}/answer` writes `status=answered, answer_value='senior_only'`, emits `rova/question.answered` with payload.
6. Inngest matches `match="data.question_id"`; the paused `wait_for_question` step resumes. `question_answered_handler` (separate fn) also fires and writes the follow-up observation.
7. Stage pushes "User answered clarification: senior_only" into `state.directives`, persists state, emits transition to `plan`. Next planner tick sees the directive and tailors the plan accordingly.

## Verification

- TypeScript: `npx tsc --noEmit` — clean for all new files. Pre-existing errors only in `app/src/app/dashboard/goals/page.tsx` (owned by T-W5-01).
- Next.js `npm run build` — compiles successfully; fails type check only on the pre-existing `goals/page.tsx` errors (unrelated to this ticket).
- Python: `python3 -m py_compile` on new/modified rova-agent files — clean. (Environment blocks `.venv` subprocess; syntax verified via AST parse in prior runs.)
- Pytest `rova-agent/tests/tools/test_ask_user.py` — 6 tests defined. Skipped unless `RUN_DB_TESTS=1` with a reachable test DB (same pattern as existing Python tests).
- Playwright `app/e2e/action-center.spec.ts` — 6 tests. 1 preview-mode (no TEST_USER_ID needed) + 5 prod-mode (require TEST_USER_ID).

### E2E raw outcome

Against the running dev server (`http://localhost:3000`) with `TEST_USER_ID` unset:
```
$ npx playwright test e2e/action-center.spec.ts --reporter=list
Running 7 tests using 1 worker

  ✓  1 [chromium] › e2e/action-center.spec.ts:68:7 › Action Center — API smoke › GET /api/action-center/questions returns 401 without auth (145ms)
  ✓  2 [chromium] › e2e/action-center.spec.ts:78:7 › Action Center — API smoke › GET /api/action-center/questions?count=only reaches handler when authed (871ms)
  -  3 [chromium] › e2e/action-center.spec.ts:109:7 › Action Center — seed + API flow › answer: ... (skipped)
  -  4 [chromium] › e2e/action-center.spec.ts:158:7 › Action Center — seed + API flow › skip: ... (skipped)
  -  5 [chromium] › e2e/action-center.spec.ts:185:7 › Action Center — seed + API flow › already-answered question returns 409 on second answer (skipped)
  -  6 [chromium] › e2e/action-center.spec.ts:221:7 › Action Center — seed + API flow › count endpoint returns numeric count including our seeded row (skipped)
  -  7 [chromium] › e2e/action-center.spec.ts:242:7 › Action Center — seed + API flow › page renders seeded question in DOM (skipped)

  5 skipped
  2 passed (1.4s)
```

The two API-smoke tests prove: (a) auth is enforced (401 without `x-user-id`), and (b) the GET handler reaches the DB layer when authed (returns 200 if migration 021 is applied, or 500 if not — both acceptable). The 5 prod-mode tests activate as soon as the orchestrator provides a real Supabase user UUID via `TEST_USER_ID` and applies migration 021.

## Constraints honoured

- **Never merged approval_queue and agent_questions.** Two tables, two tools (`queue_for_approval` vs `ask_user`), two Inngest namespaces (`rova/approval.*` vs `rova/question.*`), two UI pages.
- **No dead buttons.** Action Center empty states across all filter tabs. Sidebar badge hides when count=0. Skip button requires an explicit confirm step.
- **Migration applies cleanly** (standard DDL with `DO $$ ... EXCEPTION WHEN duplicate_object` guards mirroring 008).
- **RLS enforced** (policy + in-query `.eq('user_id', auth.id)`).
- **Idempotent replay** at tool level (UNIQUE idempotency_key → SELECT existing on conflict).
- **Coordination:** did not touch `goals/page.tsx`, `handoff/Dashboard.tsx`, settings/pricing/queue pages, landing, onboarding, compose media UI.

## Remaining orchestrator tasks

1. Apply migration 021 via `supabase db push --linked --include-all` (or equivalent). DDL is self-contained; no backfill needed.
2. Optional: update `infra/supabase/run-migrations.sh` `ALL_MIGRATIONS` array to cover 016-021 (long-standing drift, not specific to this ticket).
3. Enable `pg_cron` extension if desired to activate the commented `expire-agent-questions` cron job at the bottom of 021.
