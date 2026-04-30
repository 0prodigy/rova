# Wave 1 Validator Report

Date: 2026-04-30 / 2026-05-01 (IST midnight)
Branch: `main` (commits `fbad224`, `f8fa7d6` on top of W1-T6 `0fbee69`)
Validator: Claude Opus 4.7 against cloud Supabase `<project-ref>`

## Verdict

**SHIPPABLE.** Wave 1 (run-state visibility + manual pause / resume / cancel)
works end-to-end against cloud Supabase, driven from a real browser at
`/jobright/runs/[id]`. All four control transitions flip the DB row through
the live Inngest handler chain and the UI reflects every flip via Supabase
Realtime within 1–3 seconds.

Two production-blocking bugs surfaced; both are now fixed and committed.
Two scripts (`scripts/build.sh`, `scripts/run-user-flow.sh`) still require
Docker and are out of scope for the cloud-dev path — they are not regressions
introduced by W1.

## What was tested

| Surface | Driver | Result |
|---|---|---|
| `/jobright/runs/[id]` initial render | preview browser | header, status badge, live state strip, plan timeline, step log all populate from server-fetched data |
| Pause click → `paused` | preview browser | optimistic update + Realtime UPDATE flips badge; Pause greyed, Force Resume enabled |
| Force Resume click → `running` | preview browser | Realtime flips badge back; Force Resume greyed, Pause enabled |
| Blocked banner | DB-injected `status=blocked` + reason | red banner with reason text + inline Force Resume / Cancel buttons rendered |
| Cancel click → `cancelled` | preview browser | Realtime flips badge to `cancelled`; all four control buttons disabled |
| API-only round trip | curl + service-role psql | `/api/runs/[id]/{pause,resume,cancel}` all return 202; rova-agent Inngest handler observed in agent.log; DB shows expected `paused_at`, `resumed_at`, `last_error='cancelled by …'` columns |
| Heartbeat cron | passive observation in agent.log | cron ticks once a minute, hits `aget_state` for non-terminal rows, advances `current_node` / `current_thought` / `last_heartbeat_at`; no longer crashes (see Bug 2 below) |
| pytest (full suite) | `uv run pytest -q` | **285 passed** in 6.43s |
| Next.js build | `npm run build` | **✓ Compiled successfully in 2.2s**, 70 pages generated |

### Screenshots (in this directory)

- `01-run-detail-running.png` — initial state, status=`running`, plan timeline, full step log (note: step log preserves the prior `heartbeat.error` rows — primary-source evidence of Bug 2 below)
- `02-after-pause.png` — status=`paused`, Pause greyed
- `03-after-force-resume.png` — status=`running`, Force resume greyed
- `04-blocked-banner.png` — red banner with reason + inline Force Resume / Cancel
- `05-after-cancel.png` — status=`cancelled`, all controls disabled

## Bugs found and fixed

### Bug 1 — supabase_realtime publication empty for W1 tables
**Symptom:** clicking Pause / Resume / Cancel updated the DB but the UI never
re-rendered without a full page reload. Root cause: the cloud Supabase wipe
created `agent_runs` + `agent_observations` outside the `supabase_realtime`
publication and with default REPLICA IDENTITY (PK only), so Realtime sent
nothing on UPDATE.

**Fix (commit `f8fa7d6`):** new migration
`supabase/migrations/20260501010000_002_realtime_publication.sql` that
idempotently adds the three W1 tables to `supabase_realtime` and sets
`REPLICA IDENTITY FULL` on `agent_runs` + `agent_observations` so
`payload.new` carries every column the RunDetail component reads. Applied to
cloud DB.

### Bug 2 — heartbeat + run-control crash because `langgraph.checkpoints` not on search_path
**Symptom:** every minute the agent log spammed `relation "checkpoints" does
not exist` from the heartbeat cron, and the run-control resume handler
silently no-op'd against the same error. Root cause: baseline migration 001
intentionally placed the LangGraph checkpointer tables in the `langgraph`
schema, but `AsyncPostgresSaver.from_conn_string()` issues unqualified
queries (`SELECT ... FROM checkpoints WHERE thread_id = $1 ...`). Default
`search_path` for the `postgres` role is `"$user", public, extensions` —
no `langgraph`.

**Fix (commit `fbad224`):** added `ALTER ROLE postgres SET search_path TO
langgraph, public;` to migration 002. asyncpg's DSN parser does not accept
the libpq `?options=-c search_path=…` syntax (verified empirically — the
URL form makes connections fail with `unknown: All connection attempts
failed`), so role-level default is the only durable fix that works for
both psycopg (used by AsyncPostgresSaver) and asyncpg (used by everything
else in rova-agent). Applied to cloud DB.

After this fix: heartbeat cron output went from `errored=2, advanced=0` to
`errored=0, stuck=N` (correct outcome — synthetic test rows have no real
checkpoint, so heartbeat correctly emits a `heartbeat.stuck_no_next`
observation and exits cleanly).

### Bug 3 — Force Resume on a paused-with-no-checkpoint row had no UI effect
**Symptom:** the operator clicks Pause on a fresh run, then clicks Force
Resume; the row stays `paused` because the resume handler emits
`manual_resume_no_checkpoint` and returns noop — the optimistic UI update
flickers and Realtime reverts it. Owner's bar is "watch it work", and this
felt broken even though the audit row was correct.

**Fix (commit `f8fa7d6`):** in `_handle_resume`, when the row is `paused`
AND no checkpoint exists, still emit the audit alert AND clear
`paused_at` + flip status back to `running`. The `awaiting_human` and
`blocked` no-checkpoint branches are unchanged because those wait
conditions cannot be satisfied by a bare resume. Test renamed to
`test_resume_no_checkpoint_paused_unstucks_row` and re-asserts both the
new return contract and the SQL update fired.

## Bugs not fixed (deferred)

1. **`scripts/build.sh` and `scripts/run-user-flow.sh` require Docker.** The
   cloud-dev path explicitly avoids Docker; these scripts are unreachable on
   that path. Not a regression introduced by W1. Suggested ticket: add a
   `cloud-build.sh` that wraps `cd app && npm run build` + `cd rova-agent &&
   uv build` and use that as the bare-metal preflight; reserve the Docker
   scripts for compose-mode releases only.

2. **`current_node` / `current_thought` get cleared by the heartbeat for
   stuck rows.** When the heartbeat finds a row whose graph is at a
   savepoint with no next node, it writes a `heartbeat.stuck_no_next`
   observation but also nulls out the live-strip fields. This is fine for
   real runs (the next node has already cleared them) but on synthetic
   demo rows it makes the live-strip blank after one tick. Suggested
   ticket: only clear those fields when status actually advances, not on
   every stuck tick.

3. **Pause/Resume API auth-fallback header still works in dev.** `getAuthUser`
   falls back to `x-user-id` header when no Supabase cookie is present —
   this is a known dev/test convenience but should be gated on `NODE_ENV !==
   'production'` per the runbook (§1.5). Already noted in
   `00-plan/17-bootstrap-and-runbook.md`. Recommend a separate hardening
   pass before tagging a release.

## Production-readiness checklist

| Gate | Status | Notes |
|---|---|---|
| `cd rova-agent && uv run pytest -q` | ✓ green | 285 passed, 2 deprecation warnings |
| `cd app && npm run build` | ✓ green | compiled in 2.2s, 70 pages, includes `/jobright/runs/[id]` and `/creator/runs/[id]` |
| `cd app && npm run lint` | not blocking | 17 pre-existing lint errors in `useApi.ts` and `user-avatar-menu.tsx`, flagged in runbook §4 (not introduced by W1) |
| Inngest handlers registered | ✓ | `/api/inngest` PUT returns `{"ok": true}` with 9 functions |
| Realtime publication | ✓ fixed | cloud DB has agent_runs + agent_observations + operator_alerts in supabase_realtime; REPLICA IDENTITY FULL set |
| Heartbeat cron | ✓ fixed | runs every minute against cloud DB without errors |
| Pause / Resume / Cancel API contracts | ✓ | all three return 202 with audit row written; Inngest event published |
| Pause / Resume / Cancel UI flips | ✓ | live-tested in browser, screenshots above |
| `scripts/build.sh` (Docker) | ⚠ skip | Docker-mode only; not on cloud-dev path |
| `scripts/run-user-flow.sh` (Docker) | ⚠ skip | Docker-mode only; not on cloud-dev path |

## Test data left behind

For the owner to clean up later if desired:

- Auth user: `<test-user-id>` / `w1-validator@rova.dev`
  / password `REDACTED_TEST_PASSWORD` (created via `auth/v1/admin/users`,
  email_confirmed=true, email-only)
- Profile row: same UUID + the existing Google-auth user
  `ae9001b2-a902-4658-898a-a5e614b9b5b4` / `test-user@example.com` (the
  agent_runs row was retargeted to this UUID so the existing browser session
  could see it through RLS)
- Synthetic agent_runs row: `11111111-1111-1111-1111-111111111111`
  (status=cancelled, owner=ae9001b2-…) + 3 agent_observations rows under
  the same run_id

To clean up:
```sql
DELETE FROM public.agent_observations WHERE run_id = '11111111-1111-1111-1111-111111111111';
DELETE FROM public.agent_runs         WHERE id     = '11111111-1111-1111-1111-111111111111';
DELETE FROM public.operator_alerts    WHERE subject_id = '11111111-1111-1111-1111-111111111111';
DELETE FROM public.profiles           WHERE id = '<test-user-id>';
-- Then via Supabase Admin API:
-- DELETE https://<project-ref>.supabase.co/auth/v1/admin/users/<test-user-id>
```

## Verdict

**SHIPPABLE.** The owner can open `/jobright/runs/<id>` in a browser, see
live state, and click Pause / Force Resume / Cancel — each one works.
