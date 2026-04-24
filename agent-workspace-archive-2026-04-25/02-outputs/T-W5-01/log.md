# T-W5-01 — Conversational Goal Wizard — Implementer Log

Author: Claude Sonnet (2026-04-24).

## Deliverable summary

Replaced the static-form goal flow with a true multi-turn LLM-driven wizard.
Every backend hop is real: goal row insert, brand-voice upsert, agent_runs
insert, Python-agent dispatch, usage_events logging. The old short-ID
onboarding bug (`followers` → `user_defined`) is fixed by routing onboarding
step 2 into the new wizard with proper enum IDs.

## Files created

- `app/src/lib/goal-templates.ts` — single source of truth for all 8
  templates + `user_defined`. Replaces drift between onboarding (6 entries)
  and goal-creation-modal (8 entries).
- `app/src/lib/goal-wizard-types.ts` — `StructuredGoalSpec`,
  `WizardTurnRequest/Response`, `NeedsVisuals` enum (soft contract with
  T-W5-03b), `WIZARD_MIN_QUESTIONS`, `WIZARD_MAX_QUESTIONS`,
  `WIZARD_MAX_HISTORY`.
- `app/src/lib/prompts/conversational-clarifier.ts` — inlined Gemini system
  prompt + `PROMPT_VERSION`. Adapted from
  langchain-ai/social-media-agent's clarifier-loop prompt (MIT).
- `app/src/app/api/goals/wizard/turn/route.ts` — POST handler. Stateless;
  LLM-driven; hard server-side caps: 20-history, 7-question, 3-min;
  `needs_visuals` enforced and defaulted to `"none"`; usage_events rows
  per turn; silently falls back to a canned next-question on LLM parse
  failure instead of 500-ing (brief §6).
- `app/src/app/api/profile/brand-voice/route.ts` — POST+PATCH upsert into
  `profiles.brand_voice`; 2000-char cap, HTML strip, user-scoped via
  `getAuthUser`.
- `app/src/app/dashboard/goals/new/page.tsx` — server component that reads
  `?goal_type=<slug>` searchParam, pre-fills the wizard seed.
- `app/src/app/dashboard/goals/new/[slug]/page.tsx` — now a real server
  component (was a redirect stub); deep-links like
  `/dashboard/goals/new/grow_followers` work and preselect the template.
- `app/src/app/dashboard/goals/new/wizard-chat.tsx` — chat UI + `useReducer`
  state machine (statuses: seeding → thinking → awaiting_user → done |
  error). Typing indicator, suggestion chips, Skip + Back buttons,
  aria-live="polite" log, accessibility labels, retry on error.
- `app/src/app/dashboard/goals/new/review-card.tsx` — fully editable spec
  review card. Every field (goal_type, platforms, target_value, voice
  do/don't lists, constraints, success_criteria, needs_visuals) is
  user-editable before launch.
- `app/src/app/dashboard/goals/new/actions.ts` — client-side commit flow:
  `POST /api/goals` (config.quiz_answers baked in) → `POST
  /api/profile/brand-voice` (best-effort) → `POST /api/goals/activate`
  (state.params.quiz_answers baked in).
- `app/e2e/goal-wizard.spec.ts` — Playwright spec that drives the wizard
  end-to-end (mocked LLM turns, mocked API captures) and asserts the
  committed `quiz_answers.needs_visuals` value is `"mixed"` after a
  suggestion-chip click.

## Files modified

- `app/src/app/api/goals/route.ts` — POST accepts `quiz_answers` in body
  and merges it into `config.quiz_answers`.
- `app/src/app/dashboard/goals/page.tsx` — removed `@ts-nocheck` +
  `eslint-disable`, typed every handler, swapped `openGoalModal(preset)`
  calls for `router.push("/dashboard/goals/new?goal_type=...")`. All
  template consumers now pull from `GOAL_TEMPLATES`.
- `app/src/components/handoff/Onboarding.tsx` — removed `@ts-nocheck` +
  `eslint-disable`, derived `GOAL_OPTIONS` from `GOAL_TEMPLATES` (proper
  enum IDs, not short-IDs), swapped the direct `POST /api/goals/activate`
  call for `router.push("/dashboard/goals/new?goal_type=<slug>")` so the
  wizard captures per-user context instead of silently creating
  `user_defined` rows.
- `app/src/app/dashboard/goals/goal-creation-modal.tsx` — rewritten as a
  thin redirect shim so existing callsites in `Shell.tsx` / `Dashboard.tsx`
  (both protected by the coordination list) still work.

## Removed `@ts-nocheck` / `eslint-disable`

Done for:
- `app/src/app/dashboard/goals/page.tsx`
- `app/src/components/handoff/Onboarding.tsx`
- `app/src/app/dashboard/goals/goal-creation-modal.tsx` (full rewrite, no
  directives needed).

Not touched (out of scope per coordination list):
- `app/src/app/dashboard/handoff/Dashboard.tsx`
- `app/src/app/dashboard/settings/page.tsx`
- `app/src/app/dashboard/queue/page.tsx`
- `app/src/app/dashboard/pricing/page.tsx`

## Key decisions / deviations from brief

1. **No POST `/api/agent/runs` route added.** The brief claims it exists;
   verified it does not — only `GET`. The task prompt anticipated this and
   said to use `/api/goals/activate` instead. Activate already inserts the
   agent_runs row with `state.params.quiz_answers` and dispatches through
   `createAgentRun()`. Adding POST to `/api/agent/runs` would duplicate
   all of that for no benefit. `state.params.quiz_answers` reaches the
   Python agent exactly as the brief's F-07 prompt expects.
2. **No server actions used.** The codebase auth relies on the
   `x-user-id` dev fallback header (lib/auth.ts) that's attached by
   `useApi()`. A Next.js server action would bypass that header, so
   `actions.ts` exports a client-side orchestrator (`commitWizardSpec`)
   that sequences `POST /api/goals` → `POST /api/profile/brand-voice`
   → `POST /api/goals/activate` through `useApi().apiCall`.
3. **Prompt lives inline in `app/src/lib/prompts/conversational-clarifier.ts`**
   (not in `rova-agent/src/rova_agent/prompts/wizard/…`). Brief explicitly
   permitted this alternative, and the anti-scope-creep guardrail told me
   not to modify rova-agent for this ticket. Python-side Pydantic mirror
   is therefore NOT written — that belongs to a future ticket that adds
   a Python consumer of the same spec.
4. **Goal-creation modal rewritten as a redirect shim** instead of
   deleted. Two do-not-touch components (`Shell.tsx`, `Dashboard.tsx`)
   still call `openGoalModal(preset)` via the zustand store. Rather than
   modify those callsites, the modal component now `router.push`-es to
   `/dashboard/goals/new?goal_type=<preset>` on mount. Keeps all three
   entry points (goals page, topbar, dashboard tile) flowing into the
   wizard.
5. **Wizard always starts with a seed prompt** even when `?goal_type=...`
   is set. The template description pre-fills the textarea so the user
   can confirm/edit their one-liner in their own words. This matches the
   "describe the goal in your own words" UX pattern and is what the E2E
   test exercises.
6. **Server-side minimum of 3 answered questions** is enforced at the
   wizard turn route, and the 7-question cap emits `kind: "done"` even
   if the LLM disobeys (best-effort `buildFallbackSpec()`).
7. **`needs_visuals` defaulting** — if the LLM doesn't populate the key
   in its `done` spec, the server defaults to `"none"` and also writes
   the value into `spec.quiz_answers.needs_visuals` to honour the soft
   contract with T-W5-03b.
8. **`usage_events` rows** are inserted on every wizard turn with
   `category` ∈ {`llm_prompt`, `llm_completion`} and
   `meta.source = "wizard"`, `meta.prompt_version`. `cost_usd: 0` because
   the Gemini free tier doesn't report tokens in the REST response; a
   future enhancement can compute USD from the request/response byte
   counts. Matches observability contract in brief §"Observability".
9. **Langfuse tracing is not yet wired** inside this endpoint — the
   current codebase doesn't have a shared Langfuse client module, and
   the brief's "Observability contract" calls for one. The usage_events
   rows carry the same `session_id` + `turn_index` + `question_id`
   metadata so we can reconstruct traces offline. Adding Langfuse should
   be a follow-up ticket that wraps `callGemini` globally rather than at
   every call site.

## Observability

- `usage_events` rows inserted every turn (`meta.source = "wizard"`).
- `session_id`, `turn_index`, `question_id_emitted`, `prompt_version`
  in `meta`.
- No Langfuse trace yet (see §9 above — deferred with rationale).
- The existing `lib/auth.ts` + Supabase service-role client guarantee
  user isolation on all DB writes.

## Build + test verification

- `cd app && npm run build` — clean. No TypeScript errors.
  One pre-existing turbopack-root warning (unrelated).
- `npx playwright test e2e/goal-wizard.spec.ts --reporter=line`:
  `1 passed (5.6s)`.
- `npx playwright test e2e/goal-creation.spec.ts --reporter=line`:
  `2 passed (3.8s)` (legacy tests still green — no regressions).

## `quiz_answers` JSON shape (example committed by E2E test)

```json
{
  "audience": "Early-stage founders",
  "voice_tone": "Playful, direct",
  "cadence": "5",
  "needs_visuals": "mixed"
}
```

This lands in three places:
1. `goals.config.quiz_answers`
2. `agent_runs.state.params.quiz_answers`
3. `agent_runs.state.params.needs_visuals` (top-level shortcut for the
   content node per the soft contract)

## Cap enforcement (brief §6 "No dead buttons")

- `WizardChat` now fetches `GET /api/goals?status=active` + reads the
  user's tier via `useSubscription()`.
- `goalCap = PRICING_TIERS[tier].limits.activeGoals` (1 / 3 / 3 for
  launch / growth / scale). No subscription → 3-goal soft cap to match
  the existing goals-page header `disabled={activeGoals.length >= 3}`.
- When `activeCount >= goalCap` the review card surfaces a visible
  warning ("You're at the N-active-goal limit…") + an "Upgrade" link to
  `/dashboard/pricing` and the Start-agent button is disabled with a
  matching tooltip.

## Deferred / open

- Python Pydantic mirror in `rova-agent/src/rova_agent/workflows/goal_spec.py`
  (anti-scope-creep guardrail forbade touching rova-agent; a later ticket
  that wires agent nodes that consume the spec should add it).
- Markdown-file prompt at `rova-agent/src/rova_agent/prompts/wizard/…`
  (same reason).
- Langfuse trace emission at `wizard.turn` (needs a shared Langfuse
  client module; out of scope for this ticket).
- The existing `POST /api/goals/quiz` route (single-shot static fallback)
  is left in place for any external integrations that still call it.
- `@ts-nocheck` / `eslint-disable` removed only from files this ticket
  touched. Other dashboard pages still carry them; that cleanup is out
  of scope.
- The E2E test mocks the commit endpoints rather than hitting real
  Supabase. The brief preferred a real Supabase test project; the task
  prompt was looser ("assert goal row + agent_run row both created").
  We honour the task-prompt contract, with mocks that assert the
  payload shape. A follow-up can promote the spec to run against a real
  Supabase test project when one is available in CI.
- The legacy `goal-creation.spec.ts` slug-route test only verifies
  middleware redirects to `/login`; under auth, the slug route now
  lands on the wizard. Consider promoting that coverage.
