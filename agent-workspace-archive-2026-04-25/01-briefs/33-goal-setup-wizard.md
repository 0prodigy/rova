# Brief 33 — Goal Setup Wizard (F-07 + F-08)

## Model + thinking level
Sonnet.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/13-frontend-plan.md` §7
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/11-agent-runtime.md` §6 (prerequisites)
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/linkedin-outreach-playbook-2026.md` (defaults for rate-limits)

## OSS inspiration
- `vercel/platforms` onboarding wizard — step UI pattern.
- `langchain-ai/social-media-agent` human-in-loop config screens.

## Scope
1. `/dashboard/goals/page.tsx` — grid of 4+ goal cards:
   - LinkedIn Interviews (F-07) — active
   - Instagram Collabs (F-08) — active
   - Others (drive_traffic, grow_followers, build_authority) — "Coming soon" (opens waitlist modal)
2. `/dashboard/goals/new/[slug]/page.tsx` — 4-step wizard, client component with local state + Zustand:
   - Step 1 Context: role (F-07) / niche (F-08), target persona, geography
   - Step 2 Tone & brand voice: 2-3 sample posts textarea, do/don't chips, seed voice extracted via `llm_draft`
   - Step 3 Constraints: daily rate limits (defaults from playbook: LI connect 20, DM 50; IG DM 100), auto-approve toggles per action_type, cost cap
   - Step 4 Review: summary + "Start agent" -> POST to agent start route
3. On submit:
   - `PATCH /api/profile/goal-params` updates `profiles.goal_params[<slug>]` and `profiles.auto_approve`.
   - `PATCH /api/profile/brand-voice` writes `profiles.brand_voice` (also embeds to long memory kind=`brand_voice` via rova-agent).
   - `POST /api/agent/runs { goal, params }` -> creates `agent_runs` row + Inngest `rova/run.started`.
4. Prerequisite preview: before Step 4, show green/red checks for each prerequisite item. If account not connected, deep-link to `/dashboard/accounts`.
5. Guardrail: respect tier active-run cap; show upgrade CTA if exceeded.

## Out of scope
- Goal editing post-launch (phase 2).
- Templates library.

## Files to create/modify
- MOD `/dashboard/goals/page.tsx`
- MOD `/dashboard/goals/new/[slug]/page.tsx`
- NEW `app/src/app/dashboard/components/wizard/` (step-frame, progress bar, stepX forms)
- NEW `app/src/app/api/profile/goal-params/route.ts`
- NEW `app/src/app/api/profile/brand-voice/route.ts`
- NEW `app/src/app/api/agent/runs/route.ts` (create — depends on brief 31 that may also define GET; merge carefully)
- NEW `app/src/hooks/useGoalWizard.ts`

## Contract
- `POST /api/agent/runs` signs request to rova-agent (HMAC via `ROVA_AGENT_SERVICE_TOKEN`), returns `{run_id}`.
- Wizard validation: every step blocked on required fields; Zod schema.
- After launch, redirect to `/dashboard/agent/runs/[run_id]`.

## Definition of done
- [ ] Wizard renders end-to-end; form state persists across steps.
- [ ] Launching F-07 creates `agent_runs` row + Inngest event.
- [ ] Brand-voice writes embed to `agent_memory_long`.
- [ ] Prerequisite check blocks launch when LinkedIn not connected.
- [ ] Tier gate: free user hitting active-run cap -> upgrade CTA.
- [ ] E2E test covers wizard -> agent run created.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/33-goal-setup-wizard/log.md`
