# Brief 27 — Inngest: Primary Durability Backbone + Schedules

## Model + thinking level
Sonnet.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/11-agent-runtime.md` §4, §10
- `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/002-durability-layer.md`
- **Required:** `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/agno-production-patterns-2026.md` §2
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/inngest-python-patterns-2026.md`

## OSS inspiration
- Inngest Python SDK examples (`inngestdev/inngest-py` repo `/examples`).
- Agno cookbook `cookbook/04_workflows/` (workflow patterns; we implement the durable shell ourselves via Inngest).
- `langchain-ai/social-media-agent` trigger/schedule patterns (conceptual fit).

## Scope
Inngest is the **primary durability layer**. Each stage of a goal loop = one Inngest step = one `agent.run()` / `team.run()` invocation with Agno session rehydrated from Postgres.

1. `rova_agent/workflows/inngest_app.py` — Inngest client init with `INNGEST_EVENT_KEY` + `INNGEST_SIGNING_KEY`. Serve endpoint mounted at `/inngest` on FastAPI (with signature verification).
2. Event definitions:
   - `rova/run.started { run_id }`
   - `rova/run.stage_done { run_id, next_stage }`
   - `rova/run.tick { run_id }`
   - `rova/run.approved { run_id, approval_id }`
   - `rova/run.rejected { run_id, approval_id, reason }`
   - `rova/run.cancelled { run_id }`
   - `rova/run.outcome_poll { run_id }`
   - `rova/billing.reconcile` (cron)
   - `rova/memory.hard_delete { user_id }` (30d delay)
3. Durable functions — **spell out step topology per goal**. Each step wraps one stage with `step.run("<stage>", fn=...)`:

   **F-07 topology** (one function, dispatches by `next_stage`):
   ```
   f07_run(event):
       step.run("rehydrate", load_state)
       match next_stage:
         "prerequisites_check": step.run("prerequisites", f07.prerequisites_check)
         "strategy_plan":       step.run("strategy",    f07.strategy_plan)
         "discover_prospects":  step.run("discover",    f07.discover_prospects)   # recruiter-discovery step
         "draft_warmups":       step.run("draft_wu",    f07.draft_warmup_actions) # draft step
         "draft_connects":      step.run("draft_cn",    f07.draft_connection_notes)
         "wait_for_approvals":  step.waitForEvent("run.approved", timeout="7d")   # approval-wait step
         "send_warmups":        step.run("send",        f07.send_warmups)         # send step
         "follow_up_day4":      step.sleepUntil(eta); step.run("dm4", f07.follow_up_dm_day4)
         "follow_up_day8":      step.sleepUntil(eta); step.run("dm8", f07.follow_up_dm_day8)
         "follow_up_day14":     step.sleepUntil(eta); step.run("dm14", f07.follow_up_dm_day14)
         "outcome_ingest":      step.run("ingest",      f07.outcome_ingest)       # outcome-ingest step
         "learn":               step.run("learn",       f07.learn)                # learning step
         "weekly_report":       step.run("report",      f07.weekly_report)
       send_event("rova/run.stage_done", { run_id, next_stage: compute_next() })
   ```

   **F-08 topology**: same skeleton with IG stages (recruiter-discovery → brand-discovery, cadence day 2/5/10, no deeplink leg). Analytics stage routes via Meta Graph provider.

4. `process_approval(event)` — on `rova/run.approved`, mark row, emit `rova/run.stage_done` with `next_stage="send"`. On `auto_approved` (from `approval_enqueue` tool), directly trigger send step.
5. `outcome_poll(event)` — polls adapter inbox + analytics; updates outcomes. Scheduled `cron("*/30 * * * *")` per active run.
6. `weekly_report_cron` — `cron("0 15 * * MON")`, fans out per user with active runs.
7. `daily_tick_cron` — `cron("0 3 * * *")` — schedules next-day tick per active run at user's `profiles.goal_params.run_hour_utc`.
8. `memory_hard_delete(event)` — 30d-delayed hard-delete.
9. `billing_reconcile_cron` — `cron("0 2 * * *")`.
10. Next.js proxy routes:
    - `POST /api/agent/approvals/[id]/approve` → Inngest `rova/run.approved`.
    - `POST /api/agent/approvals/[id]/reject` → `rova/run.rejected`.
11. Idempotency: Inngest dedupes by event `id`. Our events use `id = "{run_id}:{stage}:{attempt}"`.

## Out of scope
- Stage bodies (briefs 24, 25).
- Approval UI buttons (brief 32).

## Files to create/modify
- NEW `rova-agent/src/rova_agent/workflows/__init__.py`
- NEW `rova-agent/src/rova_agent/workflows/inngest_app.py`
- NEW `rova-agent/src/rova_agent/workflows/f07_run.py`
- NEW `rova-agent/src/rova_agent/workflows/f08_run.py`
- NEW `rova-agent/src/rova_agent/workflows/schedules.py`
- MOD `rova-agent/src/rova_agent/main.py` (mount inngest route + signature middleware)
- NEW `app/src/app/api/agent/approvals/[id]/approve/route.ts`
- NEW `app/src/app/api/agent/approvals/[id]/reject/route.ts`
- NEW `rova-agent/tests/workflows/test_inngest_dispatch.py`
- NEW `rova-agent/tests/workflows/test_step_resume.py`

## Contract
- Inngest signature verification required.
- Every durable fn wraps side-effectful work in `step.run` so Inngest retries are safe.
- Retries: 3 attempts, exponential backoff 30s / 2m / 10m.
- Every step begins by rehydrating our `AgentState` + Agno session (by `session_id=run_id`) and short-circuits on existing observation row with same `run_id:stage:attempt`.

## Definition of done
- [ ] Inngest Cloud dev-mode receives events in local dev.
- [ ] `run.started` triggers F-07 step sequence that persists Agno session rows.
- [ ] `step_resume` test: kill mid-step; retry reuses stored observation (no duplicate external call).
- [ ] Daily tick cron spawns expected events for a test user.
- [ ] Approval round-trip: Next.js → Inngest → rova-agent → Agno Team resumes with rehydrated session.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/27-inngest-workflows/log.md`
