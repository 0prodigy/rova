# T-W5-01 — Conversational Goal Wizard

## Model + thinking level
Sonnet, high thinking on the multi-turn dialog state machine.

## Why this ticket exists
Wave 3's `33-goal-setup-wizard.md` shipped a static form (`/dashboard/goals/new/[slug]`) plus an LLM endpoint at `/api/goals/quiz` that returns five prewritten questions in one shot. The CEO rejected this: the UX is a form, not a conversation, and the questions don't adapt to what the user said two turns ago. This ticket rebuilds **the UI and the orchestration endpoint** into a true conversational clarifier. The existing `/api/goals/quiz` POST body stays callable for the single-shot path (kept for anyone hitting it from a custom integration) — this ticket adds a **new** multi-turn endpoint.

## OSS inspiration (required — per PRINCIPLES.md §4)
- `langchain-ai/social-media-agent` — their human-in-loop clarification graph. Copy the clarifier node prompt + the "done-when-we-have-enough" stop condition, adapt to our `goals` schema. Credit in file header.
- `vercel/ai-chatbot` (TS) — streamed chat UI shape. Copy the message-bubble component idea; do NOT import their repo.

## Scope

### 1. New API: `POST /api/goals/wizard/turn`
Multi-turn dialog endpoint. Body:
```ts
{
  session_id: string,           // client-generated uuid for the wizard session
  goal_type?: string,           // optional — if user selected a template, else undefined
  seed_one_liner: string,       // user's initial intent ("grow my IG to 10k")
  history: Array<{
    role: "user" | "assistant",
    content: string,
    question_id?: string        // on assistant turns, the id of the question asked
  }>,
  last_user_answer?: string,    // the most recent user reply, if any
  skipped_question_ids?: string[]
}
```
Response:
```ts
| { kind: "question", question_id: string, text: string, description: string, suggestions: string[], is_optional: boolean, progress: { asked: number, minimum: number, maximum: number } }
| { kind: "done", spec: StructuredGoalSpec, summary_markdown: string }
```

The endpoint calls Gemini with a system prompt that:
1. Reads the conversation so far.
2. Decides if it has enough to produce a structured spec. Minimum 3 answered (not skipped) questions. Maximum 7 turns.
3. If not done: emits **one** next question + why-we're-asking + three click-to-accept suggestion chips.
4. If done: returns the `StructuredGoalSpec` (see §5) and a markdown summary the UI can render as "here's what I heard".

System prompt lives in `rova-agent/src/rova_agent/prompts/wizard/conversational_clarifier.md` (versioned; Next.js reads it via HTTP from agent service OR the prompt is duplicated into `app/src/lib/prompts/conversational_clarifier.ts` with a `PROMPT_VERSION` constant — pick the HTTP path to stay consistent with `prompt_versions` table).

### 2. New UI: `/dashboard/goals/new` (no `[slug]`)
The existing `/dashboard/goals/new/[slug]/page.tsx` currently `redirect()`s to `/dashboard/goals` — kill that behavior. Replace `/dashboard/goals/new/page.tsx` with a chat-style stepper:
- Header: "Let's set up your goal" + progress pill "Q3 of ~5".
- Scrollable message list (assistant bubble + user bubble alternating).
- Input: textarea + suggestion chips. Enter submits. Shift+Enter newline.
- "Skip" button per question (sends `skipped_question_ids`).
- "Back" button reverts the last user turn (pops history by 2).
- When `kind === "done"`: render the spec as an editable review card. User can tweak any field inline. "Start agent" button commits.

### 3. On "Start agent" — commit flow
One server action (`app/src/app/dashboard/goals/new/actions.ts`) that:
1. Calls `POST /api/goals` with the spec. Existing route at `app/src/app/api/goals/route.ts` accepts `goal_type`, `target_description`, `platforms`, `metric_name`, `target_value`, `target_timeframe`, `config` — reuse as-is. Add a new optional body field `quiz_answers: Record<string, string>` that the route writes into `config.quiz_answers`.
2. If the spec includes a brand-voice paragraph, PATCH `profiles.brand_voice` via a new `/api/profile/brand-voice` route (POST+PATCH, validates text ≤ 2000 chars, user-isolated via `getUserId`).
3. Calls the existing `POST /api/agent/runs` at `app/src/app/api/agent/runs/route.ts` (confirmed to exist as of this brief) to start the agent. The server action must pass `params.quiz_answers` in the POST body; the route forwards through the HMAC-signed client in `app/src/lib/rova-agent-client.ts`. **Do not** modify the runs route's signature in this ticket — if the implementer finds the route doesn't accept `quiz_answers` in its current body contract, add the passthrough in a minimal edit (≤20 LOC) and document in the log. The key contract: `state.params.quiz_answers` must reach `generic_goal.py`'s `_build_plan_prompt` (lines 54-69 already consume it) — if the route drops the field, fix it there.
4. Redirect to `/dashboard/agent/runs/[run_id]` (exists per Wave 3).

### 4. UX requirements (non-negotiable)
- Typing indicator on assistant turn.
- Error state: if `/api/goals/wizard/turn` 500s, show "I lost my train of thought — try again" with retry.
- Accessibility: every chip + button has aria-label; chat list has role="log", aria-live="polite".
- Mobile: chat fills viewport; input pinned to bottom.
- Visual: match existing dashboard glass-card aesthetic (see `app/src/app/dashboard/components/card.tsx`).

### 5. StructuredGoalSpec shape (frozen contract)
```ts
interface StructuredGoalSpec {
  goal_type: "grow_followers" | "increase_engagement" | "build_authority" | "drive_traffic" | "generate_leads" | "brand_awareness" | "get_interviews" | "land_collabs" | "user_defined";
  custom_title?: string;                 // free-text name; used as display title
  target_description: string;            // one-sentence goal
  platforms: string[];                   // e.g. ["instagram"]
  metric_name: string;                   // e.g. "follower_count"
  target_value: number;                  // numeric target
  target_timeframe: string;              // e.g. "60 days"
  audience: string;                      // description, free text
  voice: {
    tone: string;                        // e.g. "playful, direct"
    do: string[];                        // ≤5 items
    dont: string[];                      // ≤5 items
    sample_posts: string[];              // optional user-provided samples
  };
  cadence: {
    posts_per_week?: number;
    outreach_per_day?: number;
  };
  constraints: string[];                 // free-text list of things to avoid
  success_criteria: string[];            // how we'll know we're winning
  needs_visuals: "none" | "image" | "gif" | "video" | "mixed"; // consumed by T-W5-03b
  quiz_answers: Record<string, string>;  // every Q id → user's raw answer (skipped = omitted)
}
```
This TypeScript interface lives in `app/src/lib/goal-wizard-types.ts`. Python mirror `rova-agent/src/rova_agent/workflows/goal_spec.py` (Pydantic). Both files must exist; CI check that field names match.

### 6. No dead buttons rule
If `useSubscription()` reports the user is at their active-goals cap, the "Start agent" button is disabled with tooltip "Upgrade to add more goals" deep-linking to `/dashboard/pricing`.

## Files to create / modify

| Action | Path | Notes |
|--------|------|-------|
| NEW | `app/src/app/dashboard/goals/new/page.tsx` | Replaces the redirect; chat-style stepper |
| DELETE | `app/src/app/dashboard/goals/new/[slug]/page.tsx` | Redirect-only page, no longer needed |
| NEW | `app/src/app/dashboard/goals/new/actions.ts` | Server action: commit spec + start run |
| NEW | `app/src/app/dashboard/goals/new/wizard-chat.tsx` | Client component; state via `useReducer` |
| NEW | `app/src/app/dashboard/goals/new/review-card.tsx` | Editable spec review before launch |
| NEW | `app/src/app/api/goals/wizard/turn/route.ts` | POST multi-turn endpoint |
| NEW | `app/src/app/api/profile/brand-voice/route.ts` | POST + PATCH, 2000-char cap, RLS via service role + getUserId |
| MOD | `app/src/app/api/goals/route.ts` | Accept `quiz_answers` in POST body, write to `config.quiz_answers` (lines 69-94) |
| NEW | `app/src/lib/goal-wizard-types.ts` | `StructuredGoalSpec` + `WizardTurnRequest` + `WizardTurnResponse` |
| NEW | `rova-agent/src/rova_agent/workflows/goal_spec.py` | Pydantic mirror |
| NEW | `rova-agent/src/rova_agent/prompts/wizard/conversational_clarifier.md` | System prompt, versioned |
| NEW | `rova-agent/src/rova_agent/prompts/wizard/__init__.py` | Export `load_clarifier_prompt()` |
| MOD | `app/src/app/dashboard/goals/page.tsx` | Replace any "Coming soon" CTA on a goal card that should now link to `/dashboard/goals/new?goal_type=<slug>` |
| NEW | `app/tests/e2e/goal-wizard-conversational.spec.ts` | Playwright E2E (see §E2E) |

## Out of scope (explicitly)
- Post-launch goal editing (phase 2 — show the existing `/dashboard/goals/[id]` page unchanged).
- Voice sample embedding into long memory — separate, existing, brief 26. This ticket only writes `profiles.brand_voice` text; embedding is someone else's problem.
- Voice cloning / TTS.
- Multi-goal bulk create.

## Database
No migration. Columns used:
- `goals.goal_type`, `.target_description`, `.platforms`, `.metric_name`, `.target_value`, `.target_timeframe`, `.config` (jsonb — new key `quiz_answers` inside).
- `profiles.brand_voice` (text, exists).
- `agent_runs.state.params.quiz_answers` (jsonb, exists).

## Observability contract
- Every call to `POST /api/goals/wizard/turn` emits a Langfuse trace named `wizard.turn` with: session_id, turn_index, question_id_emitted or `done`, usd_cost.
- `usage_events` row with `category = 'llm_prompt'` + `llm_completion`, `run_id = null`, `meta.source = 'wizard'`.
- One `goals` row inserted on launch logs an OTel span `goal.created` with goal_type + platforms attributes.

## Guardrails
- System prompt instructs the LLM to never ask more than 7 questions. Server-side cap: hard-fail with `{kind: "done"}` after the 7th assistant turn regardless of LLM output.
- Sanitize user input: strip HTML, cap textarea at 2000 chars.
- Reject a session where `history.length > 20` to prevent runaway loops.

## E2E test path (required)
`app/tests/e2e/goal-wizard-conversational.spec.ts`:
1. Sign in (reuse existing auth fixture).
2. Navigate `/dashboard/goals/new?goal_type=grow_followers`.
3. Assert first assistant message renders within 3s.
4. Type "Grow my Instagram to 10k in 60 days" + submit.
5. Mock `/api/goals/wizard/turn` for deterministic test (intercept with Playwright route + fixture responses in `app/tests/fixtures/wizard-turns.json`).
6. Click three suggestion chips across three turns, skip one.
7. When review card appears, edit `target_value` to 8000, click "Start agent".
8. Assert navigation to `/dashboard/agent/runs/<uuid>`.
9. Assert `SELECT * FROM goals WHERE user_id = $test_user ORDER BY created_at DESC LIMIT 1` has `target_value = 8000` and `config->>'quiz_answers'` is a non-empty jsonb object. (Use the Supabase service-role client in the test teardown.)

Do NOT mark Done until this test runs green against a real Supabase test project.

## Definition of done
- [ ] `/dashboard/goals/new` renders chat UI end-to-end.
- [ ] Multi-turn endpoint returns `kind: "question"` → `kind: "done"` based on conversation state, not a static count.
- [ ] Review card allows editing every `StructuredGoalSpec` field before launch.
- [ ] `goals` row created has `config.quiz_answers` populated.
- [ ] `profiles.brand_voice` updated when user provided voice sample.
- [ ] `agent_runs.state.params.quiz_answers` reaches `_build_plan_prompt` (verify via log or unit test).
- [ ] Upgrade CTA shown when user is at active-goals cap (no dead "Start agent" button).
- [ ] Playwright spec green.
- [ ] Langfuse trace `wizard.turn` visible in dashboard.
- [ ] `usage_events` row written per turn.
- [ ] `02-outputs/T-W5-01/log.md` written.

## Anti-scope-creep guardrail
If you find yourself modifying `generic_goal.py` or `queue.py`, stop — this ticket does not touch the agent runtime. If you find yourself modifying `approval_queue` — that's T-W5-02's territory.

## Progress log
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/T-W5-01/log.md`
