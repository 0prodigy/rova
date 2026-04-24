# Rova — End-to-End Validation Runbook

> **Purpose.** This is the document the orchestrator follows, top to bottom, to certify that Rova is shippable. Every step pairs an **action** with an **expected observation** and a **SQL or HTTP probe** that confirms the state flipped. If any step fails, jump to §Y "When something breaks."
>
> **Audience.** The orchestrator (Claude), and any future human operator executing an unattended launch smoke.
>
> **Versioning.** Anchored to Wave 5 implementation (T-W5-01 through T-W5-04 + T-W5-03b in-flight). Re-author when the agent-run state machine, `media_assets` schema, or `approval_queue` shape change.

---

## 0. Prerequisites & environment setup

### 0.1 Stack to stand up

Three processes must be running on the dev box. Use `.claude/launch.json` (VSCode) or the root `Makefile`:

```bash
# from repo root
make dev         # brings up Next.js :3000, rova-agent :8000, inngest-dev :8288
make logs        # tail everything
make stop        # cleans ports 3000 / 8000 / 8288
```

Expected after `make dev`:
- `http://localhost:3000` → Next.js dev server (Rova landing)
- `http://localhost:8000/health` → `{"status":"ok","db":"ok"}`
- `http://localhost:8288` → Inngest dev dashboard. **14 functions must be registered** under the `rova-agent` app (goal loop ticks, approval handlers, question resume handler, crons, trigger handlers). If the count is lower, the Python app did not discover the workflows module — see §Y.

### 0.2 Environment variables

Required in `app/.env.local`:

| Var | Needed for |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | all |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | all |
| `SUPABASE_SERVICE_ROLE_KEY` | API routes |
| `GEMINI_API_KEY` | wizard, planner, content gen, persona, recommendations |
| `FAL_API_KEY` | media generation (T-W5-03a, 03b). If unset → `/api/media/generate` returns 503. |
| `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `NEXT_PUBLIC_RAZORPAY_KEY_ID` | §6 payments smoke |
| `NEXT_PUBLIC_APP_URL=http://localhost:3000` | OAuth redirects |
| `NEXT_PUBLIC_ROVA_DEV_PREVIEW=1` | lets Playwright E2E specs run against the dashboard without Supabase auth (see each Wave-5 log) |

Required in `rova-agent/.env`:

| Var | Needed for |
|---|---|
| `SUPABASE_DB_URL=postgres://…` (direct Postgres connection string) | agent DB writes |
| `GEMINI_API_KEY` | planner/act prompts |
| `ZERNIO_API_KEY_FALLBACK` (optional) | only if running in the legacy shared-key mode; default flow uses per-user keys from `profiles.zernio_api_key` |
| `HMAC_SECRET` | Next.js ↔ Python internal RPC (`/api/agent/runs/dispatch`) |
| `INNGEST_EVENT_KEY` / `INNGEST_SIGNING_KEY` | in dev, the Inngest CLI injects defaults — leave unset locally |
| `FAL_API_KEY` | T-W5-03b video gen tool (`tools/media.py`) |
| `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` / `LANGFUSE_HOST` (optional) | trace emission; no-ops if unset |

Optional:
- `MEDIA_GEN_ENABLED=false` — kill switch for media gen (§8).

`make env-check` covers the required set for the agent service.

### 0.3 DB migrations

Migrations 005–022 must all be applied. From repo root:

```bash
make migrate                                      # supabase db push --linked --include-all
# OR, if the CLI is unavailable:
./infra/supabase/run-migrations.sh                # applies 016–022 (script was stale for 016–021; T-W5-03a brought it current)
```

**Wave-5 migrations that must land:**
- `020_approval_queue_optional_run.sql` (pre-existing, sanity)
- `021_agent_questions.sql` (T-W5-02 — Action Center)
- `022_media_assets.sql` (T-W5-03a — media library)

Sanity query (run in Supabase SQL editor):
```sql
SELECT table_name
FROM information_schema.tables
WHERE table_schema = 'public'
  AND table_name IN ('agent_questions', 'media_assets', 'approval_queue', 'agent_runs')
ORDER BY table_name;
-- Expect 4 rows.
```

### 0.4 Supabase Storage bucket (one-time manual step)

In Supabase Studio → Storage → **New bucket**:

| Field | Value |
|---|---|
| Name | `rova-media` |
| Public | **Off** (all reads are 24h signed URLs) |
| File size limit | 25 MB |
| Allowed MIME types | `image/png, image/jpeg, image/webp, image/gif, video/mp4` |

Without this, any media-gen path returns `storage_upload_failed` and the approval card still renders with a text-only draft (graceful degrade), but the DoD for Goal A is not met.

### 0.5 Test user provisioning

Two options — **use the dev header for scripted smoke; use real magic-link for UI walkthrough**:

**Option A — Dev header (fastest).** `lib/auth.ts` accepts `x-user-id: <uuid>` when Supabase session is absent. Reserve `00000000-0000-0000-0000-000000000001` as the canonical QA user. Seed once:

```sql
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-000000000001', 'rova-qa@example.com')
ON CONFLICT (id) DO NOTHING;
INSERT INTO public.profiles (id, display_name, subscription_tier)
VALUES ('00000000-0000-0000-0000-000000000001', 'Rova QA', 'growth')
ON CONFLICT (id) DO UPDATE SET subscription_tier = 'growth';
```

**Option B — Real sign-up.** Visit `/` → **Sign up free** (hero CTA, deep-links to `/login?intent=signup`) → enter email → click magic-link from inbox. The login page supports both Google OAuth and Supabase `signInWithOtp` per T-W5-04.

### 0.6 Zernio key (per-user, BYO)

Login → `/dashboard/settings` → paste a valid Zernio API key → **Save**. The Settings page validates against Zernio's `/profiles` before persisting. Without a valid key, `/dashboard/accounts` is gated by the "Zernio API Key Required" card — do not attempt the connection flow below until this is green.

---

## 1. Smoke: is the stack live?

Run these top-to-bottom. Each must pass before attempting a goal run.

```bash
# Next.js app
curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/api/health
# Expect: 200

# Python agent
curl -s http://localhost:8000/health | jq .
# Expect: { "status": "ok", "db": "ok", "version": "..." }

# Inngest dev dashboard has functions registered
curl -s http://localhost:8288/v0/apps | jq '.[] | {id, name, functions: (.functions | length)}'
# Expect an app with >=14 functions. If 0: the Python service didn't register — see §Y.
```

UI smoke:
1. Open `http://localhost:3000/` → landing renders with teal gradient hero, four-platform strip (LinkedIn/Instagram solid, X/Bluesky with "Soon" badge), pricing teaser, FAQ accordion, footer with real links (no `href="#"`).
2. Click **Sign up free** (hero) → lands on `/login?intent=signup`, heading reads **"Create your Rova account"**, both Google-OAuth button and email magic-link form visible.
3. Footer links `About / Blog / Terms / Privacy` all resolve to real pages (200, not 404, not `#`).

---

## 2. Goal A — Grow IG followers (canonical happy path)

This is the **launch-gating scenario**. If Goal A does not complete, v1 is not shippable.

### 2.1 Prerequisites

```sql
-- Test user exists
SELECT id FROM auth.users WHERE id = :user_id;
-- Instagram account connected via Zernio
SELECT platform, zernio_account_id, insights_status
FROM social_accounts
WHERE user_id = :user_id AND platform = 'instagram';
-- Expect 1 row. insights_status may be NULL/fetching/complete; agent does not block on it.

-- Subscription tier at least Launch (image-only) or Growth (video-enabled)
SELECT subscription_tier FROM profiles WHERE id = :user_id;
-- Expect 'launch', 'growth', or 'scale'. If NULL, the wizard's goal-cap check falls back to a 3-goal soft cap.

-- No existing active goal of this type (cleanup)
UPDATE goals SET status='archived'
WHERE user_id = :user_id AND goal_type = 'grow_followers' AND status = 'active';
```

Connect IG via Zernio if missing: `/dashboard/accounts` → click Instagram tile → Zernio headless OAuth → return to `/dashboard/accounts` → row appears in the grid.

### 2.2 UI walkthrough

1. `/dashboard` → sidebar renders **Goals / Action Center / Approvals / Agent runs / Usage / Settings**. Empty dashboard shows `"Dashboard is idle — activate your first goal"` card (no fake "0/1 new followers" — audit blocker #1 verified).
2. `/dashboard/goals` → **"+ Create new goal"** (disabled with tooltip "3 / 3 active goals — archive one to add more" only if at cap).
3. Goal picker tile **Grow followers** → wizard opens at `/dashboard/goals/new?goal_type=grow_followers`.
4. **Wizard turn 1:** the seeded prompt pre-fills "Grow my Instagram followers". Edit to: _"I want to grow from 500 → 2000 IG followers in 60 days, helpful posts, playful voice."_ Press send.
5. **Wizard turns 2-5:** the LLM asks 3–7 questions (Gemini-driven, falls back to a canned sequence on parse failure). Answer each. One question will surface `needs_visuals`; select **Mixed (image + short video)** from the suggestion chip. Each turn appears within ~3s.
6. **Review card** → every spec field (goal_type, platforms, target_value, brand voice do/don't, constraints, success_criteria, needs_visuals) is editable. Confirm `needs_visuals = "mixed"`.
7. Click **Start agent** → redirect to `/dashboard/agent/runs/<run_id>`.

Wizard SQL probe (after commit):
```sql
SELECT goal_type, platforms, config->'quiz_answers' AS quiz, status, created_at
FROM goals
WHERE user_id = :user_id
ORDER BY created_at DESC LIMIT 1;
-- Expect:
--   goal_type   = 'grow_followers'
--   platforms   = ['instagram']
--   quiz        = non-null JSON including needs_visuals='mixed'
--   status      = 'active'
```

Brand-voice upsert:
```sql
SELECT brand_voice FROM profiles WHERE id = :user_id;
-- Expect a non-null JSON/text with do/don't lists from the wizard.
```

### 2.3 Agent run — what to observe

Within ~30 seconds of **Start agent**, expect:

```sql
-- Run row created
SELECT id, goal_id, status, tick, state->'params'->'quiz_answers'->>'needs_visuals' AS visuals
FROM agent_runs
WHERE user_id = :user_id
ORDER BY created_at DESC LIMIT 1;
-- Expect: status='running', tick >= 0, visuals='mixed'.

-- First observation lands within ~30s
SELECT tick, node_id, thought, action->>'tool' AS tool
FROM agent_observations
WHERE run_id = :run_id
ORDER BY tick, created_at LIMIT 5;
-- Expect at least one row with a one-sentence thought and a typed action.tool.
```

Within 2–5 minutes, expect drafts in the approval queue and (for `needs_visuals='mixed'`) at least one media asset:

```sql
SELECT id, action_type, platform, status, draft_content
FROM approval_queue
WHERE user_id = :user_id AND run_id = :run_id
ORDER BY created_at DESC;
-- Expect >= 1 row with action_type='post_publish', platform='instagram', status='pending'.

SELECT id, kind, status, storage_path, cost_usd
FROM media_assets
WHERE user_id = :user_id
ORDER BY created_at DESC LIMIT 5;
-- Expect >= 1 row with kind='image' (or 'video' once T-W5-03b's agent node invokes it), status='ready'.
```

Inngest dashboard (`http://localhost:8288/stream`) events in order:
1. `rova/goal.activated` — fires on `/api/goals/activate` commit.
2. `rova/tick.run` — repeating, 1 per planner tick.
3. `rova/approval.requested` — one per draft pushed to the queue.
4. `rova/question.asked` — only if the agent invokes `ask_user` (see §5).

Langfuse (if configured): one trace per `agent.run.<run_id>` with child spans `plan / act / observe / learn` and, for visuals, `media.generate`. Absence of Langfuse traces is not a blocker if `LANGFUSE_*` env is unset; `usage_events` is authoritative.

### 2.4 Definition of Done — Goal A

- [ ] `approval_queue`: ≥1 row with `status='pending'` for this run.
- [ ] `media_assets`: ≥1 row with `kind='image'` and `status='ready'` linked to a pending approval (`action_payload->'media'->>'asset_id'` matches).
- [ ] `/dashboard/action-center`: either shows 0 questions (agent had enough context) or N questions the user can answer (see §5).
- [ ] `/dashboard/agent/usage`: non-zero `tokens_in + tokens_out` and `sum(cost_usd) > 0` for this user this month.
- [ ] `usage_events`: ≥1 row with `category='media_generation'` for this run.
  ```sql
  SELECT category, sum(cost_usd), sum(units)
  FROM usage_events
  WHERE user_id = :user_id AND run_id = :run_id
  GROUP BY category ORDER BY category;
  ```
- [ ] Open the pending approval in `/dashboard/approvals` → click **Approve**. Expect:
  ```sql
  SELECT status, approved_at FROM approval_queue WHERE id = :approval_id;
  -- status='approved', approved_at non-null.
  ```
  Zernio publish attempt is logged (in dev mode without a real Zernio key the adapter returns a mocked response — acceptable); check `agent_observations` for a `tool='zernio_publish'` row with an `outcome` blob.

**Shippable with caveat.** If Zernio publish fails because of the per-user BYO-key requirement and the user hasn't added a live key, terminate at "status=approved + Zernio call attempted and logged" and treat as pass. Flag the gap in the §9 list.

---

## 3. Goal B — LinkedIn interview calls (F-07)

### 3.1 Prerequisites

```sql
-- LinkedIn connected
SELECT platform, zernio_account_id FROM social_accounts
WHERE user_id = :user_id AND platform = 'linkedin';
-- Expect 1 row.

-- Tavily/Firecrawl keys if recruiter research is wired
--   TAVILY_API_KEY in rova-agent/.env (free tier)
--   FIRECRAWL_API_KEY optional
```

Cleanup (same pattern):
```sql
UPDATE goals SET status='archived'
WHERE user_id = :user_id AND goal_type = 'get_interviews' AND status = 'active';
```

### 3.2 UI walkthrough

Same wizard path. One-liner: _"Land 10 interview calls for senior backend roles in NYC over the next 30 days. Professional but warm voice."_ `needs_visuals = "none"` (text-first outreach).

### 3.3 Agent path — what to observe

The F-07 workflow (`rova-agent/src/rova_agent/workflows/f07_linkedin.py`) runs through:
1. **Recruiter discovery** (Tavily search → candidate list). Observations have thoughts like `"researching recruiters in NYC backend space"`.
2. **Outreach strategy** (planner picks tone, sequence length, prioritization).
3. **Connection request drafts** (1–2 lines, per Zernio LinkedIn capability).
4. **DM sequence drafts** (3–5 messages, staggered).
5. **Approval queue** — one row per recruiter × action (connect_deeplink, dm).

SQL:
```sql
SELECT action_type, count(*)
FROM approval_queue
WHERE user_id = :user_id AND run_id = :run_id AND status = 'pending'
GROUP BY action_type;
-- Expect: linkedin_connect_deeplink >= 1, linkedin_dm >= 1.

SELECT category, sum(cost_usd), sum(units)
FROM usage_events
WHERE user_id = :user_id AND run_id = :run_id
GROUP BY category;
-- Expect: tavily >=1, firecrawl >=0, llm_prompt >0, llm_completion >0.
```

### 3.4 Definition of Done — Goal B

- [ ] ≥3 recruiter entries in `agent_observations` (outcome payloads include recruiter names / URLs).
- [ ] ≥1 `linkedin_connect_deeplink` draft in `approval_queue`.
- [ ] ≥1 `linkedin_dm` draft in `approval_queue`.
- [ ] `usage_events` shows `category='tavily'` (non-zero).

**Known caveat (must check `agent-workspace/05-research/zernio-linkedin-capabilities.md`).** If Zernio's API does not expose LinkedIn connection-request *sending*, then **drafts + deeplink ("open in LinkedIn")** is the DoD. Do not block launch on actual send capability.

---

## 4. Goal C — Instagram brand collab DMs (F-08)

### 4.1 Prerequisites

Same as Goal A — IG connected via Zernio, tier ≥ Launch.

Cleanup:
```sql
UPDATE goals SET status='archived'
WHERE user_id = :user_id AND goal_type = 'land_collabs' AND status = 'active';
```

### 4.2 UI walkthrough

Wizard one-liner: _"Land 5 paid brand collabs for my sustainable-fashion IG (12k followers) over the next 45 days. Warm, genuine voice."_

The wizard **is expected to ask a mid-flow clarifying question** (`needs_visuals` branch + brand-vertical targeting). This exercises the HITL question path — see §5. If no `agent_questions` row appears, it means the agent planner didn't need clarification; continue.

### 4.3 Agent path

F-08 workflow runs:
1. **Pre-outreach warm-up plan** — `agent_observations` will contain thought/action/outcome triples for the like/comment plan per target brand.
2. **Brand prospect discovery** (Zernio profile search + Tavily).
3. **DM draft sequences** for each brand prospect.

SQL:
```sql
SELECT thought FROM agent_observations
WHERE run_id = :run_id AND action->>'tool' IN ('engagement_plan','warm_up_plan')
ORDER BY tick LIMIT 5;
-- Expect >=1 row referencing "warm-up" or "engagement" before DM drafts.

SELECT action_type, count(*)
FROM approval_queue
WHERE user_id = :user_id AND run_id = :run_id AND status = 'pending'
GROUP BY action_type;
-- Expect instagram_dm >= 5.
```

### 4.4 Definition of Done — Goal C

- [ ] Warm-up engagement plan observation row exists.
- [ ] ≥5 `instagram_dm` drafts in `approval_queue`.
- [ ] If the agent asks a clarifying question mid-run, §5 flow is exercised successfully.

---

## 5. Action Center HITL verification

Covers T-W5-02. Two ways to exercise:

### 5.1 Natural exercise (during Goal C or a future Goal B)

The planner prompt includes an `ask_user` tool. When clarification is needed the agent inserts an `agent_questions` row, emits `rova/question.asked`, and the workflow transitions to `wait_for_question` (step-level `step.wait_for_event`).

### 5.2 Forced exercise (dev seed)

Next.js exposes a non-prod seed endpoint (per T-W5-02 log):

```bash
curl -s -X POST http://localhost:3000/api/test/seed-question \
  -H "x-user-id: 00000000-0000-0000-0000-000000000001" \
  -H "content-type: application/json" \
  -d '{"run_id":"<active run_id>","question_text":"Which recruiter tier should I prioritise?","options":[{"value":"senior_only","label":"Senior only"},{"value":"all_levels","label":"All levels"}]}'
```

### 5.3 Expected state

```sql
SELECT id, status, question_text, options
FROM agent_questions
WHERE user_id = :user_id
ORDER BY created_at DESC LIMIT 1;
-- Expect: status='pending', question_text non-null, options is a JSON array.
```

UI observations:
- Sidebar **Action Center** badge count = `N` (reflecting pending questions).
- `/dashboard/action-center` page renders a radio-button card with the options. Polling interval 5s.
- The `agent_runs` row for the originating run transitions to `status='waiting_approval'` (shared status with the approval pause).

### 5.4 Answer & resume

UI: click the option, click **Submit**. Or API:

```bash
curl -s -X POST http://localhost:3000/api/action-center/questions/<question_id>/answer \
  -H "x-user-id: 00000000-…" -H "content-type: application/json" \
  -d '{"answer_value":"senior_only"}'
```

Expected:
- `agent_questions.status = 'answered'`, `answer_value = 'senior_only'`.
- Inngest event `rova/question.answered` fires → matches the paused `wait_for_question` step via `match="data.question_id"` → run resumes at next planner tick.
- `agent_observations` gets a follow-up row: `thought: "user answered clarification: senior_only"`.
- `agent_runs.status` returns to `running`.

### 5.5 DoD — Action Center

- [ ] Sidebar badge increments on question insert and clears on answer.
- [ ] Answer flips DB row state and resumes the paused run (observable: next `agent_observations` row within ~15s of answering).

---

## 6. Payments smoke — Razorpay (INR)

Use Razorpay test creds. Do **not** commit real cards.

1. `/dashboard/pricing` → currency pill shows **INR** (geo-routed). Pick **Growth · monthly**.
2. Click **Start 7-day trial** (Launch) or **Upgrade** (Growth/Scale). Razorpay checkout widget opens.
3. Use Razorpay test card `4111 1111 1111 1111`, any future expiry, any CVV, OTP `1234`.
4. On widget success, client POSTs `/api/payments/verify` with `razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`.

SQL probe:
```sql
SELECT id, tier, billing_provider, status, razorpay_payment_id, current_period_end
FROM subscriptions WHERE user_id = :user_id
ORDER BY created_at DESC LIMIT 1;
-- Expect: tier='growth', billing_provider='razorpay', status='active', current_period_end in the future.

SELECT subscription_tier FROM profiles WHERE id = :user_id;
-- Expect: 'growth'.
```

Webhook:
```bash
# Razorpay pushes webhook on payment.captured.
# In Razorpay test dashboard → Webhooks → Send test event.
curl -s http://localhost:3000/api/payments/webhook -I
# Expect 405 on GET (POST-only), 200 on a legit signed webhook payload.
```

**USD is deliberately out of scope** — see §9.

---

## 7. Customer audit certification

Mapping each S1 blocker from `customer-audit-2026-04-24.md` to the runbook section that proves it's fixed:

| # | Audit blocker | Runbook § | Expected observable |
|---|---|---|---|
| 1 | Dashboard "0/1 new followers" fake target card | §1 UI smoke step (dashboard idle state) | Idle card reads "Dashboard is idle — activate your first goal." No "0/1" or "NaN%" text on pre-goal state. Fixed in T-W5-04 / dashboard pass (see `/dashboard/page.tsx`). |
| 2 | Dashboard approve button is local-only | §2.4 last checkbox + `/dashboard/approvals` click | Clicking Approve on dashboard approval card triggers `PATCH /api/agent/approvals/:id/approve`; `approval_queue.status='approved'` in DB. |
| 3 | Settings "Delete account" dead button | §0.6 then Settings | Button has an `onClick` that opens confirm → `DELETE /api/user` 200. |
| 4 | Onboarding short-ID → `user_defined` goal_type | §2.2 step 3 (wizard) | Wizard commits `goal_type='grow_followers'` (canonical enum). `/onboarding` now routes through the same wizard with enum IDs from `lib/goal-templates.ts` (per T-W5-01 log). |
| 5 | Two parallel approval queues (`/queue` vs `/approvals`) | §2.4 approve flow | `/dashboard/queue` is either deleted or redirects to `/dashboard/approvals`. Compose drafts land in `approval_queue`, not the legacy `posts` pipeline. **Verify this is actually done** — the T-W5-03a log notes the unified-approval compose path is still pending (`attachedMedia` not yet persisted to `approval_queue`). If legacy `/queue` still exists, flag in §9. |
| 6 | Compose "Edit" dead button + no media gen UI | §2.2 (media panel) | Compose page now has a working Visual panel (**Generate image** live; **Generate GIF/video** visibly disabled with tooltips). Edit button toggles inline edit (T-W5-03a log §Compose). |
| 7 | Pricing: USD buyers can't check out | §6 + §9 | INR flow works. USD is gated with a "Switch to INR or join USD waitlist" modal. **Shippable with caveat** — documented in §9. |
| 8 | Settings missing token/cost visible | §2.4 usage checkbox | Settings embeds 30-day tokens + USD KPI strip from `useAgentUsage()`. Also sidebar links to `/dashboard/agent/usage`. |
| 9 | Landing CTA → `/dashboard`, no sign-up, broken legal | §1 UI smoke steps 1–3 | Hero CTA deep-links to `/login?intent=signup`. Nav has Sign-in link. Footer legal links resolve (not `#`). T-W5-04 fixed. |
| 10 | BYO Zernio key outs the partner | §0.6 | Settings UX is explicit: "Paste your Zernio API key to connect accounts." Pre-signup, the pricing page does not mention Zernio. **Shippable with caveat** — strategic, documented in §9. |

If any row flips to ❌ during execution, open a Wave-6 ticket referencing the audit number and this runbook section.

---

## 8. Rollback / kill switches

### 8.1 Stop a runaway agent run

```bash
# From Inngest dashboard: Cancel the active run's function executions.
# Then mark the DB row:
psql $SUPABASE_DB_URL -c "UPDATE agent_runs SET status='cancelled', updated_at=now() WHERE id='<run_id>';"
# And archive any pending approvals:
psql $SUPABASE_DB_URL -c "UPDATE approval_queue SET status='rejected', reason='run cancelled' WHERE run_id='<run_id>' AND status='pending';"
```

### 8.2 Disable media gen globally

Set `MEDIA_GEN_ENABLED=false` in `app/.env.local` and restart Next.js. `POST /api/media/generate` returns 503 with `{ "error": "media_gen_disabled" }`. The Python agent tool (`tools/media.py`) reads the same flag and falls back to text-only drafts.

### 8.3 Quota-freeze a user

```sql
-- Soft freeze — zero the monthly cap for the user.
UPDATE profiles SET subscription_tier = 'free' WHERE id = :user_id;
-- Hard freeze — nuke active runs.
UPDATE agent_runs SET status='paused' WHERE user_id = :user_id AND status IN ('running','waiting_approval');
```

### 8.4 Reset test user state between runs

```sql
UPDATE goals SET status='archived' WHERE user_id=:user_id AND status='active';
DELETE FROM approval_queue WHERE user_id=:user_id AND status='pending';
DELETE FROM agent_questions WHERE user_id=:user_id AND status='pending';
UPDATE agent_runs SET status='cancelled' WHERE user_id=:user_id AND status IN ('running','waiting_approval','paused');
-- Keep observations & usage_events for audit trail.
```

---

## 9. Known gaps (deliberately NOT tested for v1)

| Gap | Why | Ticket / owner |
|---|---|---|
| Stripe USD checkout | Brief permits env-gated; USD gate modal captures waitlist, no live checkout | Wave 6 |
| GIF generation | fal.ai pricing not transparent; `/api/media/generate { kind:'gif' }` returns 501 | Wave 6 (per T-W5-03a log) |
| Platforms beyond LinkedIn + Instagram | Locked v1 scope; Accounts page tiles show "Soon" | Wave 6+ |
| Langfuse cloud keys | Optional observability; no-ops when env unset | Wave 6 (shared tracing module) |
| Real Supabase test project in Playwright | Specs mock at route level; `TEST_USER_ID` path exists but unused | Future testing-infra ticket |
| Unified compose → `approval_queue` | Compose's generated posts still write to legacy `posts` table; only agent-driven drafts land in `approval_queue`. Per T-W5-03a §Known caveats | Wave 6 — promote to new ticket |
| Python Pydantic mirror of `StructuredGoalSpec` | T-W5-01 anti-scope guardrail forbade touching `rova-agent/` | Wave 6 when a Python consumer of the spec ships |
| `run-migrations.sh` hygiene | Script was stale for 016–021; T-W5-03a brought it to 022. Verify once on CI | Orchestrator, separate chore |
| Playwright E2E under real auth | All dashboard specs require `NEXT_PUBLIC_ROVA_DEV_PREVIEW=1` to bypass auth | Wave 6 auth hardening |
| Demo MP4 / OG image on landing | T-W5-04 shipped Framer Motion demo strip; real MP4 deferred | Marketing, post-launch |

---

## 10. Sign-off checklist (orchestrator ticks before calling the advisor for launch)

**Environment**
- [ ] `make dev` brings up all three services; health endpoints green.
- [ ] Inngest dev dashboard shows ≥14 registered functions.
- [ ] Migrations 005–022 applied (`make migrate`); sanity SELECT returns 4 tables.
- [ ] `rova-media` Supabase Storage bucket created (private, 25MB, correct MIME list).

**Customer audit (S1 blockers 1–10)**
- [ ] All 10 rows in §7 marked green or documented as shippable-with-caveat in §9.

**Goal A (canonical)**
- [ ] Wizard commits a `grow_followers` goal with `needs_visuals='mixed'`.
- [ ] Within 5 min: ≥1 pending approval + ≥1 `media_assets` row (`status='ready'`).
- [ ] `usage_events` includes `media_generation` and `llm_*` categories.
- [ ] Approve click flips `approval_queue.status='approved'`; Zernio call logged.

**Goal B (F-07)**
- [ ] ≥3 recruiter observations, ≥1 connect_deeplink draft, ≥1 DM draft.
- [ ] `usage_events` includes `tavily` category (non-zero).

**Goal C (F-08)**
- [ ] Warm-up engagement plan observation exists.
- [ ] ≥5 instagram_dm drafts pending.

**HITL**
- [ ] Agent-asked or seeded question appears in `/dashboard/action-center` + sidebar badge.
- [ ] Answering resumes the paused run within 15s.

**Payments**
- [ ] Razorpay INR test card → Growth monthly → `subscriptions.status='active'` + `profiles.subscription_tier='growth'`.

**Legal / copy**
- [ ] Landing footer has zero `href="#"`; Terms/Privacy/About/Blog all 200.
- [ ] "Powered by Zernio" removed from footer.
- [ ] Login supports Google OAuth + email magic-link, heading adapts to `?intent=signup`.

**Rollback**
- [ ] `MEDIA_GEN_ENABLED=false` kill switch verified on at least one `/api/media/generate` call.
- [ ] Reset SQL block in §8.4 runs clean.

When every box is ticked, call the advisor with the sign-off summary and the goal-A / goal-B / goal-C artifact IDs (run_id, approval_id, media asset_id) for cross-check.

---

## §Y — When something breaks

### Agent stuck in `running` > 10 min

```sql
-- What was the last step?
SELECT tick, node_id, agent_name, outcome
FROM agent_steps WHERE run_id = :run_id
ORDER BY tick DESC, created_at DESC LIMIT 5;
```
Diagnostic path:
1. Check Inngest dashboard → function run status for the `rova/tick.run` chain. If a step is `Failed`, inspect the error.
2. If a step is `Waiting` (→ `wait_for_event`), the run is correctly paused for approval or question. Check `approval_queue` / `agent_questions` for an unanswered row.
3. Otherwise, emit a resume kick: `POST` event `rova/run.resume` with `{ run_id }` through the Inngest dev UI "Send event" tab.

### Approval queue not populating

1. Check `agent_observations` — does any row have `action->>'tool' = 'queue_for_approval'`? If not, the planner never produced a draft; check Gemini responses in `rova-agent` logs (`.dev-logs/agent.log`).
2. Check `guardrail_events` — the draft may have been blocked by toxicity / brand-safety.
   ```sql
   SELECT category, severity, tool_name, score, blocked
   FROM guardrail_events
   WHERE run_id = :run_id ORDER BY occurred_at DESC LIMIT 10;
   ```
3. If `blocked = true` everywhere: the prompt needs a softer tone — surface to goals team, not a bug.

### Media generation failing

```sql
SELECT id, kind, status, error_message, cost_usd
FROM media_assets
WHERE user_id = :user_id
ORDER BY created_at DESC LIMIT 5;
```
Common causes:
- `error_message LIKE 'storage_upload_failed%'` → `rova-media` bucket missing (§0.4).
- `error_message LIKE 'fal_%'` → `FAL_API_KEY` invalid or rate-limited; check `app/.env.local` + fal.ai dashboard.
- `error_message = 'quota_exceeded'` → user is at `mediaPerDay` cap (`5 / 30 / 150` for launch/growth/scale). Agent should have posted text-only; verify the fallback in `agent_observations`.

### Wizard fails to commit goal

- Browser dev console → network tab → inspect `/api/goals` + `/api/goals/activate` requests.
- 401 → `x-user-id` header not attached; re-authenticate or set the dev header manually.
- 400 with `{error: "quota_exceeded"}` → active-goal cap hit; archive an existing goal.
- 500 from `/api/goals/wizard/turn` → Gemini outage. The route falls back to a canned question; if still 500, inspect `rova-agent/.dev-logs/agent.log` for parse errors.

### Inngest dashboard shows 0 functions

The Python app didn't register on startup. In `rova-agent/.dev-logs/agent.log`, look for `registered N inngest functions`. If absent:
- Check `rova-agent/src/rova_agent/main.py` → `inngest.register(...)` call.
- Check `INNGEST_EVENT_KEY` / signing keys — in dev the CLI injects defaults, so unset is correct.
- `make stop && make dev` to restart cleanly.

---

## §X — Cross-goal DB assertions (reusable probes)

Run any time during a session:

```sql
-- Active runs for user
SELECT id, goal_type, status, tick FROM agent_runs
WHERE user_id = :user_id AND status IN ('running','waiting_approval','paused');

-- Usage spend this month
SELECT category, sum(cost_usd) AS usd, sum(units) AS units
FROM usage_events
WHERE user_id = :user_id AND occurred_at >= date_trunc('month', now())
GROUP BY category ORDER BY usd DESC;

-- Pending approvals
SELECT id, action_type, platform, status, created_at
FROM approval_queue WHERE user_id = :user_id AND status = 'pending'
ORDER BY created_at DESC;

-- Pending questions
SELECT id, question_text, status, created_at
FROM agent_questions WHERE user_id = :user_id AND status = 'pending'
ORDER BY created_at DESC;

-- Media library
SELECT id, kind, status, cost_usd, created_at
FROM media_assets WHERE user_id = :user_id
ORDER BY created_at DESC LIMIT 20;
```

---

*Runbook authored 2026-04-24 by T-W5-05. Re-author when agent state machine, approval queue shape, or media asset schema change.*
