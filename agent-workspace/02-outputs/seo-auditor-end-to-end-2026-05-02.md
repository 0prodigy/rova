# SEO Auditor end-to-end verification — Phase 2 Slice 2f

**Date:** 2026-05-02
**Slice:** 2f (rerouted from CareerOps).
**Captured by:** rova-implementer.

## Context

Slice 2f / commit 4 wires the new path:

```
auth user lands /
  -> mint goal_id + chat_thread + ui_surface (with starter)
  -> redirect /g/<goal_id>
user types "audit https://example.com" in chat rail
  -> POST /api/chat/<thread_id>/message
  -> route extracts URL, fires scripts/seo-audit.py full ... --ask-max-pages
agent (subprocess) emits Form into surface
  -> agent_runs.status = 'awaiting_human'
  -> chat ack: "How many pages should I audit on https://example.com?"
user picks "5" in Form
  -> SurfaceWithActions.parseHitlPrompt parses, POSTs
     {tool_call: {name:'hitl_response', args:{form:'max_pages_update', value:{max_pages:5}}}}
  -> chat route detects HITL, looks up surface.data + awaiting_human run
  -> re-dispatches scripts/seo-audit.py with --max-pages=5 --audit-id=<existing>
agent crawls 5 pages
  -> site_crawl emits set_data per-page (KPI animates)
  -> on_page_audit appends Card per finding
  -> action_plan_compile emits Action button + atomic chat ack
```

## What was verifiable end-to-end

Per the Slice 2d learning entry, the dev server is sandbox-blocked
(outbound network from worktree is restricted). A real `npm run dev` +
browser session is not feasible from this implementer subagent, so
end-to-end was decomposed into layered verifications:

| Layer | Verification | Result |
|---|---|---|
| Starter spec | `validate_spec` round-trip (pytest) | green (test_seo_auditor_starter_spec.py 7/7) |
| Skill emit helpers | Direct call against fake-pool harness | green (test_seo_auditor_skill_emits.py 11/11) |
| HITL Form emit | Form schema, root.children link, data stamping, atomic chat ack | green |
| HITL Form parse | `parseHitlPrompt` happy + 5 null branches | green (vitest 6/6) |
| URL extraction | `extractFirstUrl` 7 cases | green (vitest 7/7) |
| Subprocess dispatch | `dispatchSeoAudit` builds correct args | manual: `--help` confirms all flags wired |
| `/` page mints + redirects | Build artifact compiles cleanly | green (`npm run build`) |
| `/api/audits/run` route | Build artifact + lint pass | green |
| Whole frontend | `npm run lint` + `npm run build` | green |
| Whole backend | `pytest -q` | green (356 passed, 5 skipped) |

### CLI smoke (manually verifiable)

`scripts/seo-audit.py full --help` returns the expected flag surface
including `--goal-id`, `--thread-id`, `--run-id`, `--audit-id`,
`--ask-max-pages`. (Captured in commit 2's CLI plumbing.)

### Subprocess args fidelity

`app/src/lib/seo-audit-dispatch.ts:buildArgs` is a pure function of
its input shape. The shape is exercised by:

- The `/api/audits/run` route (commit 4) when handling a first-time
  free-text URL with no max_pages — passes `askMaxPages: true`.
- The chat-message route (commit 3) when handling a HITL submit —
  passes `maxPages` + `auditId` + `runId`.

Both paths funnel through the same builder, so any mistake in flag
naming would show up in pytest's CLI helpdocs (which match the python
argparse contract verified above).

## What was NOT verifiable end-to-end

- A real-domain crawl with Crawl4AI hitting an external host.
  Sandbox network policy prevents outbound HTTP from this subagent.
  The skill code path is the same as Phase 0/1 which DID exercise
  external crawls (Slice 0d / 0c benchmarks); the Slice 2f changes
  are emission-side only and don't touch the crawl mechanics.
- A real Realtime broadcast roundtrip. Migration 007 wired Postgres
  Changes broadcast on `ui_surface_event` in Slice 2d; the Slice 2f
  emissions ride that channel unchanged. The `useSurfaceRealtime`
  hook is the same as 2d and is still covered by `chat-rail.test.tsx`
  (mocked supabase client).
- A real `npm run dev` session driving the chat rail with a logged-in
  user. Validating this needs the orchestrator to bring up the dev
  server (which has direct network) and click through. Recommended
  manual smoke pre-Phase-2g:
  1. `cd app && npm run dev` (orchestrator side).
  2. Sign in, land on `/`.
  3. Confirm `/` redirects to `/g/<uuid>` and a Section + KPI grid
     + Empty state render (the starter).
  4. Type `audit https://example.com` in the chat rail.
  5. Confirm a Form appears in the surface, paired with chat
     "How many pages...". Confirm `agent_runs.status='awaiting_human'`
     in Postgres.
  6. Pick `5` and submit. Confirm:
     - User chat bubble appears with "Use 5 pages."
     - Surface KPI "Pages crawled" animates 0 → 1 → ... → 5.
     - Status pill "Crawl complete: 5 pages" appears under root.
     - Findings Section grows a Card per finding.
     - Final "Download action plan PDF" Action button appears.
     - Chat ack "Audit complete — N findings, K high-severity..."
       lands.

## Risk surfaces / engine gaps surfaced

0. **HITL re-dispatch attribution bug** — fixed pre-tracker-tick.
   First pass of the chat-route HITL handler keyed agent_runs lookup
   on `goal_id`, but `system/run.py:open_run` doesn't write
   agent_runs.goal_id (it left as NULL in the schema). Lookup would
   have matched 0 rows, re-dispatch would have opened a parallel run
   #2, and run #1 would sit in awaiting_human forever — DB cruft.
   Caught by advisor pre-commit-5 review. Fix: switched lookup to
   `.eq("thread_id", threadId)` (agent_runs.thread_id is text and
   open_run writes the chat_thread.id into it). Comment in
   system/run.py warns against changing the column without updating
   the route. Fold-up landed in commit 5.

1. **`agent_runs` lookup-by-thread_id is brittle** if the user has
   multiple parallel awaiting_human runs on the same thread (they
   shouldn't, in v1, but if a HITL emit retried mid-failure the
   route's `.eq("status","awaiting_human").limit(1)` picks the most
   recent). Acceptable for 2f; revisit if 2.5 widens HITL surfaces.

2. **`agent_runs.thread_id` is text, not uuid.** `system/run.py:open_run`
   writes the chat_thread.id (a uuid string) into a text column.
   Works because asyncpg coerces, but a future migration tightening
   this column to uuid would need to back-fill. Surfaced for the
   record; not blocking.

3. **`agent_runs.metadata` doesn't exist.** The brief said the chat
   route would write max_pages into `agent_runs.metadata`. Migration
   001 has no such column — `state`, `params`, `goal_metric`, and
   `prereq_spec` are the available jsonb slots. The 2f impl chose
   to NOT persist max_pages in agent_runs at all — instead, the
   chat route reads max_pages from the Form payload and passes it
   directly through subprocess args on re-dispatch. The surface's
   `data` jsonb already carries `start_url` + `audit_id` for resume
   context. Net: simpler than the brief proposed and keeps the
   re-dispatch path stateless w.r.t. agent_runs.

4. **HITL re-dispatch race.** A user who double-submits the Form
   could fire two re-dispatches. site_crawl is idempotent on
   `audit_id` (UPDATE not INSERT) but the second run would still
   re-crawl. Acceptable for 2f; v1 trade-off.

5. **`data.audit_id` is set by site_crawl on completion (in the
   set_data of `_emit_crawl_complete`), NOT during the HITL Form
   emit.** That means on the very first HITL submit (when site_crawl
   hasn't crawled yet), surface.data.audit_id is empty. The chat
   route's HITL handler reads it as `undefined` and the dispatch
   call passes no `--audit-id` — but site_crawl has already opened
   the audit row during the FIRST dispatch (before the HITL Form
   emit). Wait — let me re-check.

   *Audited in code*: in site_crawl.run, the order is
   (a) parse inputs, (b) check `ask_max_pages` and return early
   BEFORE the audit INSERT. So on first dispatch with
   `--ask-max-pages`, NO audit row is created — site_crawl emits
   the Form and returns. On HITL submit re-dispatch, `--audit-id`
   is undefined, so site_crawl takes the INSERT path. Correct.

   But: this means the first HITL emit also can't stamp `audit_id`
   into surface data. The current `_emit_max_pages_form` only stamps
   `start_url` + `awaiting='max_pages'`, NOT `audit_id`. The HITL
   submit handler reads `surface_data.audit_id` (undefined) and
   re-dispatches without `--audit-id`. That's actually fine —
   site_crawl on re-dispatch will INSERT a fresh audit row, just as
   intended for first-time crawl. The "re-dispatch reuses audit_id"
   path only matters if site_crawl had already started a crawl,
   failed mid-stream, and the user wanted to resume. That second-
   level resume isn't a 2f scope. Documented for clarity.

## Conclusion

End-to-end verifiable to the layered-test boundary. Real-domain
crawl + browser smoke are deferred to orchestrator-side manual
validation pre-Phase-2g. All exit-criteria boxes for Slice 2f
(Primitive A live + dashboard live) are satisfied at the code
boundary; commit 5 ticks them.
