# T-W5-02 — Action Center (HITL question queue)

## Model + thinking level
Sonnet. High thinking on the Inngest pause/resume contract; standard on the UI.

## Why this ticket exists
The agent currently has two outcomes: (a) take an action, (b) enqueue to `approval_queue` for the user to review an **outbound** action. It has no way to ask the user an inbound clarifying question mid-run ("I found two recruiters matching your profile — should I reach out to both or just Sr-level?"). Without this, the agent either gets stuck, fabricates an answer, or makes a silently wrong choice. Customers cannot drive goals to completion without it.

This ticket adds the **inbound clarification channel**: a separate table, a separate Inngest event namespace, a separate UI. Distinct in spirit from `approval_queue`; parallel in implementation.

## OSS inspiration (required — per PRINCIPLES.md §4)
- Mirror the existing `008_approval_queue.sql` migration shape — same RLS pattern, same `idempotency_key`, same `expires_at` with pg_cron stub.
- Mirror `rova-agent/src/rova_agent/tools/queue.py` for the `ask_user` tool. Copy the structure, change table name + event namespace + shape.
- `langchain-ai/social-media-agent`'s `interrupt` pattern for turns where the graph pauses on human input — same semantic, different runtime (ours is Inngest).

## Scope

### 1. Database migration `020_agent_questions.sql`
Path: `infra/supabase/migrations/020_agent_questions.sql`.
Mirror `008_approval_queue.sql`. Produce:
```sql
CREATE TYPE agent_question_status AS ENUM (
  'pending',     -- waiting for user answer
  'answered',    -- user provided an answer; Inngest will resume run
  'skipped',     -- user chose to skip; agent continues with best-guess fallback
  'expired',     -- not answered in TTL
  'cancelled'    -- run was cancelled before answer
);

CREATE TABLE public.agent_questions (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  run_id          uuid NOT NULL REFERENCES public.agent_runs(id) ON DELETE CASCADE,
  step_id         uuid REFERENCES public.agent_steps(id) ON DELETE SET NULL,
  question_text   text NOT NULL,
  reasoning       text,                       -- why the agent is asking (shown in UI)
  options         jsonb NOT NULL DEFAULT '[]', -- Array<{value: string, label: string}> — empty = free-text
  answer_value    text,                       -- value the user picked or typed
  answer_note     text,                       -- optional free-text amend
  status          agent_question_status NOT NULL DEFAULT 'pending',
  idempotency_key text UNIQUE,                 -- run_id:tick:node_id
  expires_at      timestamptz NOT NULL DEFAULT (now() + INTERVAL '24 hours'),
  created_at      timestamptz NOT NULL DEFAULT now(),
  answered_at     timestamptz
);

-- Indexes
CREATE INDEX idx_agent_questions_user_status ON public.agent_questions(user_id, status);
CREATE INDEX idx_agent_questions_run_id      ON public.agent_questions(run_id);
CREATE INDEX idx_agent_questions_expires     ON public.agent_questions(expires_at) WHERE status = 'pending';
CREATE INDEX idx_agent_questions_created     ON public.agent_questions(created_at DESC);

-- RLS
ALTER TABLE public.agent_questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "agent_questions_user_isolation"
  ON public.agent_questions FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- pg_cron stub (commented; enable after pg_cron extension)
-- SELECT cron.schedule('expire-agent-questions', '*/10 * * * *',
--   $$UPDATE public.agent_questions SET status='expired'
--     WHERE status='pending' AND expires_at < now()$$);
```
Include ROLLBACK header mirroring the existing migrations.

**Update `infra/supabase/run-migrations.sh`** (if it lists migrations explicitly; grep first).

### 2. Python agent tool — `ask_user`
Path: `rova-agent/src/rova_agent/tools/questions.py` (new file).

Contract:
```python
async def ask_user(
    *,
    run_id: UUID,
    user_id: UUID,
    tick: int,
    node_id: str,
    question_text: str,
    reasoning: str | None = None,
    options: list[dict[str, str]] | None = None,  # [{"value": "yes", "label": "Yes, reach out"}]
    ttl_hours: int = 24,
) -> AskUserResult:
    """
    Inserts agent_questions row with status=pending. Emits Inngest
    event 'rova/question.asked' with question_id. Inngest step pauses
    via waitForEvent('rova/question.answered.{question_id}', timeout=ttl_hours*3600).
    Returns {answer_value, answer_note, status: 'answered'|'skipped'|'expired'}.

    Idempotent: idempotency_key = f"{run_id}:{tick}:{node_id}".
    """
```
Mirror structure of `queue_for_approval` in `tools/queue.py` lines 44-160 — same async db insert, same Inngest emit pattern, same structured-log lines. On timeout: update row status to `expired`, return `{status: 'expired'}` so the calling node can fall back.

### 3. Inngest event wiring
New triggers in `rova-agent/src/rova_agent/workflows/triggers.py`:

- Event: `rova/question.asked` — fired by `ask_user` at the moment the row is inserted. Payload: `{question_id, run_id, user_id, question_text, options}`. No handler required — this is emitted purely so Next.js can subscribe (via webhook or Supabase realtime) if we want a toast. For v1, no subscriber is required; the UI polls `GET /api/action-center/questions`.
- Event: `rova/question.answered.{question_id}` — fired by the Next.js API route when the user answers. Payload: `{question_id, answer_value, answer_note, status}`. `waitForEvent` in `ask_user` resolves on this.

Add a new Inngest step mutation function `on_question_answered` (triggered by `rova/question.answered.*` wildcard) that:
1. Updates `agent_questions` row with answer + `status='answered'` (idempotent on re-fire).
2. Does NOT attempt to resume the run — the pausing `waitForEvent` in the originating function handles the resume.

### 4. Next.js API routes

| Method | Path | Purpose |
|--------|------|---------|
| GET    | `/api/action-center/questions` | List user's questions; query params: `status` (default `pending`), `run_id` (optional filter). Paginated. |
| POST   | `/api/action-center/questions/[id]/answer` | Body: `{ answer_value, answer_note? }`. Validates user owns question + status is `pending` + not expired. Updates row; emits Inngest event `rova/question.answered.<id>`. |
| POST   | `/api/action-center/questions/[id]/skip`   | Marks status=`skipped`; emits `rova/question.answered.<id>` with `status: 'skipped'` so agent's `waitForEvent` unblocks. |

All routes use `getUserId(request)` + `createServiceClient()`. Reject with 403 if user_id mismatch.

### 5. UI — `/dashboard/action-center`
Path: `app/src/app/dashboard/action-center/page.tsx`.
- Left rail: filter chips (All pending / Answered / Skipped / By run).
- Card list: question_text (bold), reasoning (muted), options as radio buttons if `options.length > 0` else textarea.
- Answer submit → POST → optimistic update → toast.
- "Skip" button (with confirm modal "agent will proceed with a best-guess").
- Empty state: illustration + "No pending clarifications — your agents have what they need."

**Sidebar integration:** add "Action Center" nav item in `app/src/app/dashboard/components/sidebar.tsx`. Badge with pending count (fetched via `useSWR('/api/action-center/questions?status=pending&count=true')`). If sidebar.tsx doesn't have a pattern for numeric badges, add one inline (≤30 LOC).

### 6. Inline run widget
On `/dashboard/agent/runs/[run_id]/page.tsx` (exists per Wave 3), add a section "Pending questions" that renders any `agent_questions` rows for this run. Same answer/skip UX. Use existing `<Card>` component.

### 7. No dead buttons
If the user arrives at Action Center with zero pending questions AND zero historical questions, show a helpful empty state, not a hidden page. Sidebar badge hides when count=0.

## Files to create / modify

| Action | Path |
|--------|------|
| NEW | `infra/supabase/migrations/020_agent_questions.sql` |
| NEW | `rova-agent/src/rova_agent/tools/questions.py` |
| MOD | `rova-agent/src/rova_agent/tools/__init__.py` (export `ask_user`) |
| MOD | `rova-agent/src/rova_agent/workflows/triggers.py` (add `on_question_answered`) |
| NEW | `app/src/app/api/action-center/questions/route.ts` |
| NEW | `app/src/app/api/action-center/questions/[id]/answer/route.ts` |
| NEW | `app/src/app/api/action-center/questions/[id]/skip/route.ts` |
| NEW | `app/src/app/dashboard/action-center/page.tsx` |
| NEW | `app/src/app/dashboard/action-center/question-card.tsx` |
| MOD | `app/src/app/dashboard/components/sidebar.tsx` (add nav item + badge) |
| MOD | `app/src/app/dashboard/agent/runs/[run_id]/page.tsx` (add inline questions section) |
| NEW | `rova-agent/tests/tools/test_ask_user.py` (pytest) |
| NEW | `app/tests/e2e/action-center.spec.ts` (Playwright) |

## Contract clarifications (prevent drift)

- **Event namespace difference from approval_queue:** approvals use `rova/run.approved` / `rova/run.rejected`. Questions use `rova/question.answered.<id>` (per-question scoped). Do not share.
- **Separate table:** do not add a column to `approval_queue`. Two HITL patterns, two tables.
- **ask_user is called from within a durable Inngest function** — must be idempotent on replay. `idempotency_key` enforces this at DB level (UNIQUE); the second insert raises → catch → SELECT existing row → continue with its state.
- **Shared contract with generic_goal.py:** `ask_user` is available as a tool to the planner prompt starting tick 1. The prompt template in `rova-agent/src/rova_agent/prompts/goals/*.md` must document when to invoke it — update the seed-prompts list in `prompts/seed_prompts.py` to mention the tool. Do NOT change `_build_plan_prompt` code; the tool description goes into the tools manifest the planner reads.

## Observability
- Every insert into `agent_questions` emits an `agent_observations` row with `action.type="ask_user"`, `action.payload={question_id, question_text}`, `outcome="pending"`.
- When answered, write a follow-up observation `outcome={status, answer_value}`.
- Langfuse span `tool.ask_user` wraps the full pause-and-resume duration.
- `usage_events` row with `category='llm_prompt'` (for the prompt that decided to ask) — already logged by the calling node, no new logging in this tool.

## Guardrails
- Reject `question_text` longer than 500 chars (agent should be terse).
- Reject > 4 options.
- Reject a second `ask_user` in the same tick for the same `node_id` (idempotency).
- TTL default 24h, cap at 72h.
- If `ttl` expires and agent resumes with `status='expired'`, the calling node MUST have a documented fallback — the tool itself returns the expired status cleanly.

## E2E test path (required)

### Python side — `rova-agent/tests/tools/test_ask_user.py`
Pytest. Use asyncpg against a test schema. Mock Inngest client. Test:
1. `ask_user` inserts row with pending status.
2. Second call with same `(run_id, tick, node_id)` returns existing row (idempotency).
3. Simulate answered event → tool returns `{answer_value, status: 'answered'}`.
4. Simulate timeout → tool returns `{status: 'expired'}` without raising.

### Playwright — `app/tests/e2e/action-center.spec.ts`
1. Sign in.
2. Test helper (in `app/tests/e2e/helpers/db.ts`) inserts a fake pending `agent_questions` row for the test user linked to a test `agent_runs` row.
3. Nav to `/dashboard/action-center` — assert the question renders.
4. Click first option → assert toast + row status in DB = `answered`.
5. Assert Inngest event was emitted (spy on the Next.js fetch to Inngest endpoint; stub in playwright route).

## Migration
**020_agent_questions.sql** — add to `infra/supabase/migrations/`. Update `run-migrations.sh` if it lists files.

## Out of scope (explicitly)
- Real-time push (Supabase Realtime / SSE) — v1 uses polling every 5s from the Action Center page.
- Bulk-answer UI.
- Cross-user question routing / teams — teams are out of v1.
- Translating options into the user's language.

## Definition of done
- [ ] Migration applies cleanly (test on a fresh DB + against current prod-like DB).
- [ ] `ask_user` tool callable from planner prompt; unit tests pass.
- [ ] Inngest pause/resume round-trip works (pytest integration test green).
- [ ] `/dashboard/action-center` lists pending questions for the signed-in user only (RLS verified — try with a second test user, assert no visibility).
- [ ] Sidebar badge updates on answer.
- [ ] Playwright spec green.
- [ ] `agent_observations` rows written for both ask and answer.
- [ ] Langfuse span `tool.ask_user` visible.
- [ ] `02-outputs/T-W5-02/log.md` written.

## Progress log
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/T-W5-02/log.md`
