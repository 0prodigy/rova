# T-W5-05 — E2E validation runbook

## Model
Sonnet. No code. Authoring + light scripting (one smoke script).

## Why this ticket exists
Waves 1-4 declared Done based on "build passes + tests written." The CEO rejected the result because nobody ever drove a full goal loop through to a queued approval on a real platform. This runbook is the checklist the orchestrator (and future humans) run to prove the product works. It is the gate between "feature shipped" and "customer ready."

## Deliverable
`agent-workspace/06-validation/e2e-runbook.md` — a concrete, executable, SQL-backed walkthrough for **three goals**:

- **Goal A — Grow IG followers** (goal_type=`grow_followers`, platform=`instagram`). Simplest path; exercises wizard + content gen + approval + publish.
- **Goal B — Get LinkedIn interview calls** (goal_type=`get_interviews`, F-07). Exercises outreach path: discovery → DM drafts → deeplinks → approval.
- **Goal C — Land brand collabs via IG DMs** (goal_type=`land_collabs`, F-08). Exercises adapter generality: IG DM outreach.

Plus one smoke script at `agent-workspace/06-validation/smoke.sh` that runs Goal A's happy path non-interactively against a test account and exits 0/1.

## Runbook structure (required sections, per goal)

Each of the three goal sections must have the following subsections:

1. **Prerequisites** — what must be true before starting:
   - Test user seeded (`SELECT id FROM auth.users WHERE email = 'rova-qa@example.com'`).
   - Relevant account connected via Zernio (SQL: `SELECT platform, zernio_account_id FROM social_accounts WHERE user_id = $1 AND platform = '<p>'`).
   - Active subscription tier (SQL check).
   - No existing active goal of this type (cleanup command).
   - Environment variables set (list the exact var names).

2. **Step-by-step UI path** — every click, every URL. Include:
   - Start URL.
   - For each step: "Click X" → "Expect to see Y" → **SQL to confirm state changed**.
   - Exact form inputs (so the test is reproducible).

3. **Expected DB state** — at each key milestone, a SELECT query with expected row shape. Example:
   ```sql
   -- After completing wizard for Goal A:
   SELECT goal_type, platforms, config->'quiz_answers' as quiz, status
   FROM goals
   WHERE user_id = :user_id
   ORDER BY created_at DESC LIMIT 1;
   -- Expected: goal_type='grow_followers', platforms=['instagram'], quiz non-null, status='active'
   ```
   Every milestone has at least one such SELECT.

4. **Expected Inngest events** — fire sequence, with event names:
   - `rova/goal.activated` (after agent run created)
   - `rova/run.tick` (every tick)
   - `rova/approval.created` (when draft lands in queue)
   - `rova/question.asked` (if agent invokes `ask_user`)
   - `rova/run.approved` (on user approve)
   How to verify: Inngest dev dashboard URL (`http://localhost:8288/stream`) or curl of the events API endpoint if remote.

5. **Expected Langfuse traces** — trace names to find:
   - `agent.run.<run_id>` parent
   - `plan`, `act`, `observe`, `learn` child spans
   - `media.generate` if `needs_visuals` ≠ `"none"`
   Dashboard URL pattern.

6. **Expected outcomes (definition of done per goal)** — user-facing checklist:
   - Goal A: ≥1 draft post in approval queue. Upon approve, post lands on Instagram via Zernio (or is marked `sent` and a Zernio post ID is recorded — not verifiable without a real IG handle, so use a sandbox handle if available; otherwise terminate at "status=approved + Zernio API call logged").
   - Goal B: ≥1 connect-deeplink draft + ≥1 DM draft per recruiter found; ≥3 recruiters in observation log.
   - Goal C: ≥1 IG DM draft for a brand collab prospect; pre-outreach warm-up engagement observation logged.

7. **Rollback / cleanup** — queries to reset state after the run:
   ```sql
   UPDATE goals SET status='archived' WHERE user_id=:user_id AND goal_type='grow_followers';
   DELETE FROM approval_queue WHERE user_id=:user_id AND status='pending';
   DELETE FROM agent_questions WHERE user_id=:user_id AND status='pending';
   -- etc.
   ```

8. **Known gaps** — list known blockers or manual overrides. Each gap links to an issue/ticket ID.

## Top-level sections (required)

Before the three goal sections, the runbook must include:

### Section 0 — Environment setup
- Which Supabase project (URL placeholder).
- Which Inngest env (dev vs cloud).
- Which Langfuse project.
- Test user(s) seed commands.
- How to connect a test Zernio account for IG/LinkedIn (reference the existing accounts flow).
- `.env` checklist — fields that MUST be filled to execute the runbook.

### Section X — Cross-goal DB assertions
Reusable SELECTs the orchestrator runs at any point:
```sql
-- Active runs for user
SELECT id, goal_type, status, tick FROM agent_runs WHERE user_id=:user_id AND status IN ('running','waiting_approval','paused');
-- Usage spend this month
SELECT category, sum(cost_usd), sum(units) FROM usage_events WHERE user_id=:user_id AND occurred_at >= date_trunc('month', now()) GROUP BY category;
-- Pending approvals
SELECT id, action_type, platform, status, created_at FROM approval_queue WHERE user_id=:user_id AND status='pending' ORDER BY created_at DESC;
-- Pending questions
SELECT id, question_text, status, created_at FROM agent_questions WHERE user_id=:user_id AND status='pending' ORDER BY created_at DESC;
```

### Section Y — When something breaks
For the most-likely failure modes, state symptom → diagnostic SQL/log → remediation:
- Agent stuck in `running` > 10 min → check `agent_steps` for last step, check Inngest function run status, resume via `rova/run.resume` event.
- Approval queue not populating → check `agent_observations` for action rows, check `guardrail_events` for blocks.
- Media generation failing → check `media_assets.error_message`, check `usage_events` for quota hits, check `FAL_API_KEY`.

## Smoke script — `agent-workspace/06-validation/smoke.sh`
A bash script that:
1. Reads `SMOKE_BASE_URL`, `SMOKE_TEST_USER_TOKEN`, `SMOKE_SUPABASE_URL`, `SMOKE_SUPABASE_SERVICE_KEY` from env.
2. Creates a goal directly via `POST /api/goals` with a pre-baked body that includes `quiz_answers` (mirrors what the wizard would produce). The wizard is covered by T-W5-01's Playwright spec — the smoke script skips the chat UI intentionally to stay fast and deterministic. Document this explicitly in the script's header comment so it isn't mistaken for a "skip wizard backdoor."
3. Triggers an agent run via `POST /api/agent/runs` (exists at `app/src/app/api/agent/runs/route.ts`).
4. Polls `agent_runs.status` via direct Supabase SELECT until `waiting_approval` (timeout 5 min).
5. Asserts ≥1 row in `approval_queue` for the test user.
6. Exits 0 on success, prints failing assertion + the failing SELECT on exit 1.

Target for CI gating on PRs that touch Wave 5 files; not required to run on every PR (cost + external deps).

## Files to create

| Action | Path |
|--------|------|
| NEW | `agent-workspace/06-validation/e2e-runbook.md` |
| NEW | `agent-workspace/06-validation/smoke.sh` (chmod +x) |
| NEW | `agent-workspace/06-validation/demo-recording-script.md` (referenced by T-W5-04; author this if 04 hasn't yet) |
| NEW | `agent-workspace/06-validation/README.md` — index + "how to use" |

## Out of scope
- Load testing.
- Chaos testing.
- Production observability playbook (separate future ticket).

## Definition of done
- [ ] Runbook exists with all required subsections populated for all three goals.
- [ ] Every SQL is valid (paste into Supabase SQL Editor against the real schema — no typos).
- [ ] Smoke script runs against a local dev stack and exits 0.
- [ ] Orchestrator executes Goal A runbook end-to-end and checks each box — document the run in `02-outputs/T-W5-05/goal-a-dry-run.md`.
- [ ] Gaps discovered during Goal A dry-run are filed as new tickets (Wave 6 candidates), listed in `Known gaps`.
- [ ] `02-outputs/T-W5-05/log.md` written.

## Progress log
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/T-W5-05/log.md`
