# Rova v1 Ship Spec — Complete Deployment Plan

Status: DRAFT — awaiting human approval before execution.
Date: 2026-04-24
Author: Sovereign Orchestrator (Claude)

---

## 1. Situation Assessment

### What exists and works
- **Next.js frontend**: Builds clean. 40+ pages/routes. Goals page with 8 goal types, platform selection, edit/archive. Agent chat interface. Approval queue UI. Agent runs/observations UI. Analytics, usage, memory settings pages.
- **Python agent runtime** (`rova-agent/`): FastAPI skeleton with Agno integration. F-07 LinkedIn team built (5 agents). F-08 Instagram stub. Generic goal engine (`generic_goal.py`) with plan/act/learn loop. 14 Agno tools implemented (search, draft, queue, memory, guardrails, budgets, generate_post). Inngest workflows wired. Modal deployment config.
- **Database**: 19 migrations covering agent_runs, observations, memory, approval_queue, usage, guardrails, prompt_versions, platform_adapter_state, subscription tiers, agno storage.
- **API routes**: `/api/goals/activate` creates agent_runs row and dispatches to Python agent + Inngest. `/api/agent/runs`, `/api/agent/observations`, `/api/agent/approvals`, `/api/agent/chat`, `/api/agent/directives`, `/api/agent/usage`, `/api/agent/analytics`. Payment routes (Razorpay create-order, verify, webhook). Zernio OAuth connect/callback/sync/disconnect. Subscription management.
- **Goal activation bridge**: `POST /api/goals/activate` -> creates goal row -> inserts agent_runs -> calls `POST /runs` on Python agent -> emits Inngest event as backup.

### Critical gaps that block deployment

**P0 — Runtime-breaking:**

1. **Missing `run_generic_tick` function**: `runs.py:146` imports `from rova_agent.workflows.generic_goal import run_generic_tick` but this function does not exist in `generic_goal.py`. The Python agent's POST `/runs` endpoint will crash on every request. This is the #1 blocker.

2. **No Next.js Dockerfile**: Cannot containerize the frontend. Blocks docker-compose.

3. **No `docker-compose.yml`**: User explicitly requested this. Does not exist.

4. **Instagram adapter is `NotImplementedError` stub**: `instagram_zernio.py` has `CAPABILITY_SUPPORTED = False` (so the registry won't route to it) but all methods raise `NotImplementedError`. Per PRINCIPLES.md section 3: either implement it or delete the stub bodies. Since Instagram is v1 scope (F-08), this needs real implementation.

**P1 — Feature-incomplete:**

5. **Goal setup wizard is a stub**: `/dashboard/goals/new/[slug]/page.tsx` shows "Brief 33 will ship the four-step goal setup wizard here". The user wants a dynamic onboarding quiz per goal type. This is the main UI gap.

6. **No `rova-agent-client.ts`**: The architecture doc (`10-architecture.md` line 91) references `src/lib/rova-agent-client.ts` for signed HTTP calls to the Python service. It doesn't exist. The activate route uses raw `fetch` without HMAC signing, which works in dev (HMAC middleware is optional) but will fail in production.

7. **Supabase Auth incomplete**: Auth uses `x-user-id` header fallback in dev. Real Supabase auth (magic link/Google OAuth) is partially wired but the login page needs verification.

**P2 — Quality/observability:**

8. **No E2E tests**: User explicitly requested Playwright testing of all critical flows.

9. **Stale `TODO.md`**: References phases 1-5 as complete but lists phase 6 items that are actually done. Misleading.

### What is NOT a gap (despite appearing problematic)
- `@ts-nocheck` on goals page — build passes, the page works functionally.
- `pass` statements in exception handlers — these are intentional swallow-and-continue patterns, not stubs.
- The `generic_goal.py` registers functions via Inngest, which works correctly for the Inngest pathway. The gap is only in the direct HTTP `run_generic_tick` call path.

---

## 2. Architecture Decision: Skills vs Current

### Current state
The existing `generic_goal.py` already implements LLM-driven dynamic planning:
- `_plan_step()` calls Gemini to produce a plan with `action_type`, `topics`, `search_queries`, `message_types`
- `_act_step()` dynamically generates posts or outreach based on the plan
- The 14 Agno tools ARE skills — they're just not labeled/registered as a skill registry

### Decision: Ship v1 with current architecture, introduce skill registry as v1.1

**Rationale:**
1. The current architecture works for the two v1 goals (F-07 LinkedIn, F-08 Instagram) and the generic content engine.
2. Rewriting to a skill-based architecture before deployment means shipping untested code instead of the tested code that exists.
3. The "skill-based" refactor is additive: add a SkillRegistry with metadata (name, description, platform_affinity, cost_estimate, required_capabilities), then update the planner prompt to select from registered skills. This is ~200 lines of new code on top of the existing generic engine, not a rewrite.

**What we do now (v1):**
- Fix `run_generic_tick` so the direct HTTP path works
- The LLM planner already dynamically selects between content and outreach actions
- Existing tools serve as the skill implementations

**What changes in v1.1 (next session):**
- Add `rova_agent/skills/registry.py` with `SkillDef` model and registration
- Wrap each existing tool as a registered skill with metadata
- Update the planner prompt to enumerate available skills and pick from them
- This makes the system easily extensible for new goal types without new code

---

## 3. Goal Onboarding Quiz

### Design
When a user creates a goal, they go through a dynamic questionnaire before the agent starts executing.

**Implementation approach:**
- LLM generates quiz questions based on goal_type (stored in `rova-agent/prompts/goals/quiz/`)
- Each goal type has 4-8 seed questions + the LLM can generate follow-ups
- Answers stored as `goal.config` jsonb (already exists in the DB)
- Quiz state stored in `agent_runs.state_json.pending_questions` (already in the activate route's state template)
- The agent's first tick checks if config is sufficient; if not, it emits questions to the UI

**Quiz flow:**
1. User clicks "Start goal" on a goal type tile
2. `/dashboard/goals/new/[slug]` shows the quiz wizard
3. Each question has: title, description, input type (text/select/multi-select/number), validation
4. First batch of questions comes from the seed prompt for the goal type
5. On submit, `POST /api/goals/activate` with the quiz answers in `params`
6. Agent first tick consumes the answers and may request additional info (via `pending_questions` in state)

**Per-goal-type seed questions:**

| Goal Type | Key Questions |
|-----------|---------------|
| grow_followers | Platform(s), current follower count, target count, niche/industry, posting frequency, content style preference |
| get_interviews | Target role, experience level, target companies, LinkedIn profile URL, preferred industries, geographic preference |
| land_collabs | Brand niche, follower count range of target brands, content style, preferred collaboration types, portfolio URL |
| increase_engagement | Platform(s), current engagement rate, content types that work, audience description, posting schedule |
| build_authority | Niche/topic expertise, platforms, content formats (articles/threads/videos), existing audience size |
| drive_traffic | Website URL, target pages, current traffic volume, platforms for distribution, CTA style |
| generate_leads | Business type, target customer, lead magnet, platforms, qualification criteria |
| brand_awareness | Brand name, key messages, target demographics, platforms, budget for promotion |

---

## 4. Docker Compose Setup

### Services
```yaml
services:
  nextjs:       # Next.js 16.2 frontend
  rova-agent:   # Python FastAPI agent runtime
  inngest-dev:  # Inngest dev server (local event bus)
```

### Key decisions
- Supabase stays as cloud service (not self-hosted) — the user already has a Supabase project with data
- Inngest dev server runs locally for development; production uses Inngest Cloud
- Both services share `.env` files for Supabase credentials
- Next.js communicates with rova-agent via `ROVA_AGENT_URL=http://rova-agent:8000`
- Health checks on both services

---

## 5. E2E Testing Plan

### Playwright test suite structure
```
app/e2e/
  auth.spec.ts          — login, signup, session persistence
  goals.spec.ts         — create goal via quiz wizard, verify activation
  agent-chat.spec.ts    — send message, verify tool execution, verify response
  approvals.spec.ts     — view queue, approve/reject items
  compose.spec.ts       — generate post, improve draft
  pricing.spec.ts       — view tiers, initiate checkout (test mode)
  accounts.spec.ts      — view connected accounts, connect flow (mock)
  settings.spec.ts      — update profile, set brand voice, manage Zernio key
```

### Critical happy paths
1. Sign up / login -> land on dashboard
2. Create a "grow followers" goal via quiz -> agent starts running -> observations appear
3. Agent generates posts -> they appear in approval queue -> approve one
4. Send a message in agent chat -> get actionable response
5. View pricing -> select tier -> Razorpay checkout opens (test mode)

---

## 6. Ticket Decomposition

### Wave 1: Critical Fixes (blocks everything else)

**T-001: Implement `run_generic_tick` in `generic_goal.py`**
- Wave: 1
- Agent Type: python-agent-dev
- Depends On: none
- Complexity: M
- Done Criteria: `POST /runs` creates a run and successfully dispatches a tick that writes at least one observation row. The function loads state, runs preflight, plans, acts (generate_post for content goals), and writes status_summary.
- Files: `rova-agent/src/rova_agent/workflows/generic_goal.py`

**T-002: Create Next.js Dockerfile**
- Wave: 1
- Agent Type: devops
- Depends On: none
- Complexity: S
- Done Criteria: `docker build` produces a working Next.js image. `npm run build` succeeds inside container. Production server starts and responds on port 3000.
- Files: `app/Dockerfile`

**T-003: Create `docker-compose.yml`**
- Wave: 1
- Agent Type: devops
- Depends On: T-002
- Complexity: M
- Done Criteria: `docker compose up` starts nextjs + rova-agent + inngest-dev. Next.js can reach rova-agent at `http://rova-agent:8000`. Health endpoints respond. Env vars loaded from `.env` files.
- Files: `docker-compose.yml`, `app/.env.docker` (template), `rova-agent/.env.docker` (template)

### Wave 2: Goal Onboarding Quiz + Agent Client

**T-004: Build goal setup wizard UI**
- Wave: 2
- Agent Type: frontend-ui
- Depends On: T-001
- Complexity: L
- Done Criteria: `/dashboard/goals/new/[slug]` shows a multi-step quiz. Questions are loaded from a per-goal-type config. User can answer all questions and submit. Submission calls `POST /api/goals/activate` with answers in params. Wizard shows progress indicator. Responsive on mobile.
- Files: `app/src/app/dashboard/goals/new/[slug]/page.tsx`, `app/src/lib/goal-quiz-config.ts`

**T-005: Goal quiz question configs**
- Wave: 2
- Agent Type: backend-dev
- Depends On: none
- Complexity: M
- Done Criteria: `app/src/lib/goal-quiz-config.ts` exports per-goal-type question arrays. Each question has: id, title, description, type (text/select/multiselect/number/textarea), options (for select), validation (required, min, max), placeholder. All 8 goal types have 4-8 questions each.
- Files: `app/src/lib/goal-quiz-config.ts`

**T-006: Implement `rova-agent-client.ts` with HMAC signing**
- Wave: 2
- Agent Type: backend-dev
- Depends On: none
- Complexity: S
- Done Criteria: `app/src/lib/rova-agent-client.ts` exports functions to call the Python agent with HMAC-SHA256 signed requests. Used by `/api/goals/activate` and any future agent-calling routes. Falls back to unsigned requests in dev when `ROVA_AGENT_SERVICE_TOKEN` is unset.
- Files: `app/src/lib/rova-agent-client.ts`

### Wave 3: Instagram Adapter + Auth Hardening

**T-007: Implement Instagram Zernio adapter**
- Wave: 3
- Agent Type: python-agent-dev
- Depends On: T-001
- Complexity: M
- Done Criteria: `InstagramZernioProvider` implements post, comment, follow, analytics via Zernio API calls. `CAPABILITY_SUPPORTED = True`. Registered in adapter config. Smoke test passes.
- Files: `rova-agent/src/rova_agent/adapters/providers/instagram_zernio.py`, `rova-agent/src/rova_agent/adapters/config.py`

**T-008: Verify and fix Supabase auth flow**
- Wave: 3
- Agent Type: frontend-ui
- Depends On: none
- Complexity: M
- Done Criteria: Login page works with Supabase magic link or Google OAuth. Auth guard redirects unauthenticated users. Session persists across page refreshes. Sign out works. `x-user-id` fallback remains for local dev only (gated behind `NODE_ENV !== 'production'`).
- Files: `app/src/app/login/page.tsx`, `app/src/app/auth/callback/route.ts`, `app/src/hooks/useUser.ts`, `app/src/lib/auth.ts`

### Wave 4: E2E Tests + Polish

**T-009: Set up Playwright and write E2E tests**
- Wave: 4
- Agent Type: test-engineer
- Depends On: T-001, T-002, T-003, T-004
- Complexity: L
- Done Criteria: `npx playwright test` runs 5+ test files covering: auth flow, goal creation via quiz, agent chat interaction, approval queue, compose page. All tests pass against `docker compose up` environment.
- Files: `app/playwright.config.ts`, `app/e2e/*.spec.ts`, `app/package.json` (playwright dev dep)

**T-010: Deployment readiness checklist + cleanup**
- Wave: 4
- Agent Type: devops
- Depends On: all prior
- Complexity: S
- Done Criteria: `TODO.md` updated to reflect actual state. Build passes. Lint passes. No `@ts-nocheck` on critical paths (goals page exempted if functional). Docker compose starts clean. All env var templates are complete.
- Files: `TODO.md`, various

---

## 7. Dependency Graph

```
T-001 (run_generic_tick) ──┬──> T-004 (quiz wizard UI)
                           │
T-002 (Next.js Dockerfile) ──> T-003 (docker-compose) ──> T-009 (E2E)
                                                           │
T-005 (quiz config) ──────────> T-004 (quiz wizard UI) ──>│
                                                           │
T-006 (agent client) ─────────────────────────────────────>│
                                                           │
T-007 (IG adapter) ───────────────────────────────────────>│
                                                           │
T-008 (auth fix) ─────────────────────────────────────────>│
                                                           │
                                                    T-010 (cleanup)
```

---

## 8. Parallel Wave Execution Plan

| Wave | Tickets | Can Run Parallel | Estimated Time |
|------|---------|-----------------|----------------|
| 1    | T-001, T-002, T-003 | T-001 and T-002 parallel; T-003 after T-002 | 1-2 hours |
| 2    | T-004, T-005, T-006 | T-005 and T-006 parallel; T-004 after T-005 | 2-3 hours |
| 3    | T-007, T-008 | Fully parallel | 1-2 hours |
| 4    | T-009, T-010 | T-010 after T-009 | 2-3 hours |

---

## 9. Non-Goals (explicit scope exclusions)

- **Skill registry refactor**: Deferred to v1.1. Current LLM-driven planning is sufficient.
- **Stripe integration**: Code exists but is env-gated. Not blocking deployment.
- **Video/image generation**: UI shows "Coming soon". No backend work.
- **Goals #3-#6 full agent loops**: Generic engine handles them adequately for v1.
- **LinkedIn/Instagram DM sending via Zernio**: Depends on Zernio API capabilities. Deeplinks for cold outreach is the v1 solution per ADR-007.
- **Full observability stack** (Grafana, Langfuse cloud): Works when keys are configured. Not blocking local deployment.

---

## 10. Success Criteria

v1 is shipped when:
1. `docker compose up` starts all services and the app is accessible at localhost:3000
2. A user can sign up, create a goal via the quiz wizard, and see the agent start generating content
3. Generated content appears in the approval queue and can be approved/rejected
4. Agent chat responds with actionable tool use
5. Pricing page shows tiers and Razorpay checkout works in test mode
6. At least 5 Playwright E2E tests pass
7. No `NotImplementedError` in any shipped code path
