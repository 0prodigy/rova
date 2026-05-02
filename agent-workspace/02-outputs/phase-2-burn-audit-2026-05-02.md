# Phase 2 — Pre-pivot burn audit (read-only)

**Date:** 2026-05-02
**Slice:** 2a, step 1
**Scope:** Classify every pre-pivot route, helper, hook, component, lib file, e2e spec, and script as `BURN | KEEP | UNTANGLE` so the next step can delete cleanly without breaking the live products.
**Live surfaces (must keep working at HEAD):**

- `app/src/app/audits/`, `app/src/app/audits/[audit_id]/` — SEO Auditor (Phase 0).
- `app/src/app/career-ops/` — CareerOps PoC (Phase 1).
- `app/src/app/api/career-ops/run/` — CareerOps server route.
- `app/src/app/login/`, `app/src/app/auth/callback/` — Supabase auth.
- `app/src/middleware.ts`, `app/src/utils/supabase/`, `app/src/lib/audits-db.ts`, `app/src/lib/supabase.ts`.

> Note: the brief mentioned `app/src/app/career-ops/[id]/` and `app/src/app/api/audits/`. Neither exists at HEAD. CareerOps is a single-page UI (`career-ops/page.tsx`) that POSTs to `/api/career-ops/run`. The SEO Auditor uses `[audit_id]/` (not `[id]/`).

---

## Live import surface (closed graph)

The live tree imports exactly four module groups:

1. `@/lib/audits-db` → `@/lib/supabase` → `@supabase/supabase-js`
2. `@/utils/supabase/{server,client,middleware}` → `@supabase/ssr`
3. Node stdlib + `next/server` (in `api/career-ops/run/route.ts`, `api/health/route.ts`, `api/auth/signout/route.ts`)
4. `next/font/google` (in `layout.tsx`)

Nothing in `audits/`, `career-ops/`, `login/`, `auth/`, `legal/`, `middleware.ts`, or `utils/supabase/` imports anything from `app/src/components/`, `app/src/hooks/`, `app/src/app/components/`, the pre-pivot `app/src/lib/*` files, or any `app/src/app/api/*` directory other than the live ones.

---

## Summary table

| Path | Verdict | Evidence |
|---|---|---|
| `app/src/app/page.tsx` (Framer marketing) | **UNTANGLE** | `app/src/app/auth/callback/route.ts:47` redirects to `/` on auth success → 404 if `page.tsx` is removed without a replacement. Also imports the about/blog/legal links. |
| `app/src/app/about/` | BURN | Only inbound: `page.tsx:1273`. Burn together with marketing. |
| `app/src/app/blog/` | BURN | Only inbound: `page.tsx:1283`. Burn together with marketing. |
| `app/src/app/components/waitlist-form.tsx` | BURN | Only inbound: `page.tsx:20`. POSTs to `/api/waitlist` (also burned). |
| `app/src/app/api/waitlist/` | BURN | Only inbound: `waitlist-form.tsx:13,25`. |
| `app/src/app/api/waitlist/usd/` | BURN | No inbound references found. Sibling of `api/waitlist`. |
| `app/src/app/legal/terms/`, `app/src/app/legal/privacy/` | **KEEP** | `app/src/app/login/page.tsx:267,274` links to them. Login is live. |
| `app/src/app/jobright/`, `app/src/app/creator/`, `app/src/app/goalrunner/` | n/a | Already deleted at HEAD (Phase 0). No directories present. |
| `app/src/app/api/accounts/` | BURN | No live caller. Only inbound: `e2e/accounts.spec.ts`, `e2e/api-health.spec.ts`. |
| `app/src/app/api/action-center/` | BURN | Only inbound: `useActionCenter.ts` hook (pre-pivot), `e2e/action-center.spec.ts`. |
| `app/src/app/api/agent/` | BURN | Subtree: `analytics, approvals, chat, directives, observations, runs, usage`. Only inbound: pre-pivot hooks (`useAgentRuns`, `useApprovals`, `useAgentAnalytics`, `useAgentObservations`, `useAgentUsage`), pre-pivot `RunDetailClient.tsx`, e2e specs. |
| `app/src/app/api/byok/` | BURN | Only inbound: `app/src/lib/litellm.ts:27` (pre-pivot), e2e specs. |
| `app/src/app/api/creator/` | BURN | Only inbound: pre-pivot `app/src/components/creator/{post-composer,brand-voice-form}.tsx`, e2e specs. |
| `app/src/app/api/goals/` | BURN | Subtree: `[id]/{cards,steps,plan}`, `activate, intake, quiz, start, wizard`. Only inbound: pre-pivot `creator/post-composer`, `creator/brand-voice-form`, `e2e/goal-{wizard,creation}.spec.ts`, `e2e/api-health.spec.ts`, the pre-pivot `api/jobright/scan` and `api/jobright/extension/save` proxies. |
| `app/src/app/api/jobright/` | BURN | Subtree: `applications, contacts, digest, extension, match, matches, negotiation, pdf, resumes, salary, scan, score, stories`. Only inbound: pre-pivot `e2e/jobright/*`. |
| `app/src/app/api/jobs/` | BURN | Only inbound: `app/scripts/ingest-jobs.ts` (pre-pivot CLI). |
| `app/src/app/api/profile/` | BURN | Only inbound: pre-pivot e2e. |
| `app/src/app/api/runs/` | BURN | Subtree: `[id]/{cancel,pause,resume}`. Only inbound: pre-pivot `app/src/components/runs/RunDetailClient.tsx`. |
| `app/src/app/api/skills/` | BURN | No inbound references in `app/src/`. Proxies to rova-agent `/api/skills`. |
| `app/src/app/api/test/` | BURN | Subtree: `seed-approval`, `seed-question`. Only inbound: `e2e/approvals.spec.ts`, `e2e/action-center.spec.ts`. |
| `app/src/app/api/tools/` | BURN | No inbound references. Proxies to rova-agent. |
| `app/src/app/api/user/` | BURN | Subtree: root + `preferred-currency`. Only inbound: pre-pivot e2e. |
| `app/src/app/api/auth/signout/` | KEEP | Imports only `@/utils/supabase/server`. Not currently called from any live component, but the Phase 2 dashboard will need a signout button — keeping a 4-line route is cheaper than re-deriving it. (Mocked in `e2e/settings-delete.spec.ts:67`, that spec burns; route stays.) |
| `app/src/app/api/health/` | KEEP | No inbound, no deps. Trivial. Useful for prod ops + smoke tests. Phase 2 will rely on it. |
| `app/src/components/creator/` | BURN | All seven files reference `/api/creator/*` and `/api/goals/start`. No inbound from live. |
| `app/src/components/dashboard/` | BURN | `user-avatar-menu.tsx` imports `@/hooks/useUser` (pre-pivot); `no-goal-empty.tsx` no inbound. No live caller. |
| `app/src/components/runs/` | BURN | `RunDetailClient.tsx`, `RunDetail.tsx` — both call `/api/runs/[id]/*`. No live caller. |
| `app/src/hooks/useActionCenter.ts` | BURN | Calls `/api/action-center/questions` only. No live caller. |
| `app/src/hooks/useAgentAnalytics.ts` | BURN | Calls `/api/agent/analytics`. No live caller. |
| `app/src/hooks/useAgentObservations.ts` | BURN | Calls `/api/agent/observations`. No live caller. (Phase 2 will rebuild observations UI fresh.) |
| `app/src/hooks/useAgentRuns.ts` | BURN | Calls `/api/agent/runs/*`. No live caller. |
| `app/src/hooks/useAgentUsage.ts` | BURN | Calls `/api/agent/usage`. References `byok` cap. No live caller. |
| `app/src/hooks/useApprovals.ts` | BURN | Calls `/api/agent/approvals/*`. No live caller. |
| `app/src/hooks/useApi.ts` | BURN | No live caller (referenced only by other pre-pivot hooks if at all). |
| `app/src/hooks/usePreviewMode.ts` | BURN | Re-exported from `app/src/lib/preview-mode.ts`. No live caller. |
| `app/src/hooks/useUser.ts` | BURN | Only inbound: `components/dashboard/user-avatar-menu.tsx` (pre-pivot). |
| `app/src/lib/ai.ts` | BURN | Only inbound: `api/agent/chat`, `api/goals/quiz`, `api/goals/wizard/turn` — all burning. |
| `app/src/lib/auth.ts` | BURN | Only inbound: ~22 pre-pivot api routes. Zero live callers. |
| `app/src/lib/bluesky.ts`, `facebook.ts`, `instagram.ts`, `linkedin.ts`, `twitter.ts` | BURN | Social-network OAuth helpers. Only inbound: `api/accounts/*`, `lib/social.ts`, `lib/insights.ts` — all burning. |
| `app/src/lib/byok.ts` | BURN | Only inbound: `api/byok/keys/*`, `lib/litellm.ts` (re-export) — all burning. |
| `app/src/lib/dev-auth.ts` | BURN | Only inbound: a handful of `api/{goals,creator}/*` routes — all burning. |
| `app/src/lib/goal-templates.ts`, `goal-wizard-types.ts`, `prompts/` | BURN | Only inbound: `api/goals/wizard/turn` — burning. |
| `app/src/lib/insights.ts`, `social.ts` | BURN | Only inbound: `api/accounts/*` — burning. |
| `app/src/lib/jobright-mock.ts` | BURN | Only inbound: `api/jobright/{digest,salary,matches}` — burning. |
| `app/src/lib/litellm.ts` | BURN | Only inbound: `api/creator/posts/[id]/score`, `api/creator/collabs/[id]/pitch`, `api/jobright/negotiation` — burning. (Note: the live LiteLLM egress path is `rova-agent` Python; this Next-side helper duplicates that and is not used by live products.) |
| `app/src/lib/pattern-bank/` | BURN | Only inbound: `api/creator/swipe`, `api/jobright/stories` — burning. |
| `app/src/lib/preview-mode.ts` | BURN | Only inbound: `hooks/usePreviewMode.ts` — burning. |
| `app/src/lib/rova-agent-client.ts` | BURN | Only inbound: `api/goals/activate` — burning. (rova-agent is reached differently from live `api/career-ops/run` — via `child_process.spawn`.) |
| `app/src/lib/scoring/` | BURN | Only inbound: `api/creator/posts/[id]/score`, `api/jobright/score/[jobId]`, `api/jobright/match` — burning. |
| `app/src/lib/schema.sql` | BURN | Pre-pivot Postgres bootstrap. Cloud Supabase is the source of truth; root `migrations/` (rova-agent + product migrations) replace this. No code references it. |
| `app/src/lib/migrations/` | BURN | Pre-pivot SQL (`001..004`). Same reasoning as `schema.sql`. |
| `app/src/lib/supabase.ts` | **KEEP** | Used by live `@/lib/audits-db` (`createServiceClient`) and live `auth/callback`. Also used by burning routes — those just lose a caller. |
| `app/src/lib/audits-db.ts` | KEEP | Live: SEO Auditor. |
| `app/src/utils/supabase/` | KEEP | Live: middleware + login + auth callback + audits-db. |
| `app/src/app/layout.tsx` | KEEP (Phase 2 will retone metadata) | Generic Next.js root layout. The `metadata` block is pre-pivot ("Autonomous Growth Agent", `keywords: ["AI social media agent", ...]`). Phase 2 owns the rewrite; do not burn. |
| `app/src/app/globals.css` | KEEP | Used by `layout.tsx`. |
| `app/src/app/handoff-styles.css` | KEEP (Phase 2 may retone) | `@import`-ed by `app/src/app/globals.css:2`, which `layout.tsx` includes. Defines a CSS-variable design system (`--bg-0`, `--text-1`, etc). Live audits/career-ops pages currently use plain Tailwind and do not consume these variables, but Phase 2 design work may. Burn only after Phase 2 picks a design system. |
| `app/src/app/favicon.ico` | KEEP | Standard. |
| `app/e2e/api-health.spec.ts` | BURN | Tests `/api/subscription`, `/api/goals`, `/api/accounts`, `/api/goals/quiz`, `/api/agent/runs`. All burning routes. |
| `app/e2e/auth.spec.ts` | UNTANGLE | First test hits `/dashboard` (does not exist) → trim. Second test hits `/login` (live) → keep. Smallest untangle: delete the `/dashboard` test, leave the file with the login test. |
| `app/e2e/landing.spec.ts`, `landing-revamp.spec.ts`, `rebrand.spec.ts` | BURN | Test the burning marketing page. |
| `app/e2e/{accounts,action-center,approvals,dashboard,goal-creation,goal-wizard,settings-delete,settings-usage-strip}.spec.ts` | BURN | All exercise pre-pivot api/UI surfaces. |
| `app/e2e/jobright/*.spec.ts` (10 files) | BURN | Exercise pre-pivot `/jobright` UI. |
| `app/e2e/goalrunner/landing.spec.ts` | BURN | Pre-pivot. |
| `app/scripts/ingest-jobs.ts` | BURN | Pre-pivot job ingest. Powers `api/jobs/ingest` (also burning) and `npm run ingest:jobs`. |
| `app/scripts/drive-goal.js` | BURN | Pre-pivot. POSTs to `/api/goals/activate`. |
| `app/scripts/cancel-phantom-runs.js` | BURN | Pre-pivot. Operates on `agent_runs` table. |
| `app/package.json` `"ingest:jobs"` script line | UNTANGLE | Remove the line in the same commit that burns `app/scripts/ingest-jobs.ts` (otherwise `npm run ingest:jobs` references a missing file). |
| `scripts/fire_career_goal.py` (repo root) | BURN | POSTs to rova-agent `/api/goals/start`. No `make` target references it. Only mention is its own docstring + a coder ticket. |

Counts: **BURN = 52 (top-level entries; many are subtrees)** · **UNTANGLE = 4** · **KEEP = 9** (excluding the live tree itself).

---

## Burn-safe list (zero incoming imports from live products)

These can be deleted in the next commit without breaking the live build. Each delete also burns its sole inbound caller in the same commit (so no orphan import survives).

**UI / pages:**

- `app/src/app/about/` — only inbound is the marketing page (also burning).
- `app/src/app/blog/` — only inbound is the marketing page (also burning).
- `app/src/app/components/waitlist-form.tsx` — only inbound is the marketing page.

**API routes:**

- `app/src/app/api/{accounts,action-center,agent,byok,creator,goals,jobright,jobs,profile,runs,skills,test,tools,user,waitlist}/`

**Components, hooks, lib:**

- `app/src/components/{creator,dashboard,runs}/`
- `app/src/hooks/` (entire directory — every file is pre-pivot)
- `app/src/lib/{ai,auth,bluesky,byok,dev-auth,facebook,goal-templates,goal-wizard-types,insights,instagram,jobright-mock,linkedin,litellm,preview-mode,rova-agent-client,social,twitter}.ts`
- `app/src/lib/{pattern-bank,prompts,scoring,migrations}/`
- `app/src/lib/schema.sql`

**E2E specs (sole inbound is the route they test):**

- `app/e2e/api-health.spec.ts`
- `app/e2e/{accounts,action-center,approvals,dashboard,goal-creation,goal-wizard,settings-delete,settings-usage-strip,landing,landing-revamp,rebrand}.spec.ts`
- `app/e2e/jobright/`, `app/e2e/goalrunner/`

**Scripts:**

- `app/scripts/{ingest-jobs.ts,drive-goal.js,cancel-phantom-runs.js}`
- `scripts/fire_career_goal.py`

---

## Tangle list (incoming imports from live products — must be untangled before / during burn)

| # | Tangle | Live caller | What live uses | Smallest untangle |
|---|---|---|---|---|
| 1 | `app/src/app/page.tsx` (Framer marketing) | `app/src/app/auth/callback/route.ts:47` redirects `${origin}/` on success | The route at `/` — anything renderable. | Replace `/` page with a 12-line stub: `redirect('/audits')` (or `/login` if no session). One commit, build green. Then burn the marketing tree (and `about/`, `blog/`, `waitlist-form`, `api/waitlist/*`) in a follow-up commit. **Critical ordering constraint — this commit must land before any marketing burn.** |
| 2 | `app/src/app/auth/callback/route.ts:47` | itself | Redirect target `/`. | Alternative to #1: change the redirect target to `/audits` directly. One-line commit. Same effect; less code churn. **Recommended.** |
| 3 | `app/e2e/auth.spec.ts` | itself | `/dashboard` test (test target does not exist) + `/login` test (live). | Drop the `/dashboard` test block; keep the `/login` test block. Delete in the burn commit. |
| 4 | `app/package.json` `"ingest:jobs"` | itself | Path to `scripts/ingest-jobs.ts`. | Delete the line in the same commit that burns `app/scripts/ingest-jobs.ts`. |
| 5 | `app/src/app/layout.tsx` `metadata` block | itself | Pre-pivot copy + keywords. | **Do not untangle in this slice.** Phase 2 owns the metadata rewrite when the new product home page lands. |

---

## Keep list (architect-flagged candidates that are actually load-bearing)

| Path | Reason kept |
|---|---|
| `app/src/app/legal/terms/`, `app/src/app/legal/privacy/` | `login/page.tsx:267,274` links to them. Login is live. |
| `app/src/app/api/health/` | No deps, no inbound, but Phase 2 + ops smoke tests will need a `/api/health` endpoint. Burning a 9-line file to re-add it later is silly. |
| `app/src/app/api/auth/signout/` | Phase 2 dashboard needs a signout button; route depends only on the live `@/utils/supabase/server`. The `e2e/settings-delete.spec.ts` mock that referenced it is in the burn set; the route itself is not. |
| `app/src/lib/supabase.ts` | Used by live `@/lib/audits-db.ts` and `auth/callback`. |
| `app/src/lib/audits-db.ts` | Live SEO Auditor. |
| `app/src/utils/supabase/{server,client,middleware}.ts` | Live auth + middleware. |
| `app/src/middleware.ts` | Live. |
| `app/src/app/layout.tsx`, `globals.css`, `favicon.ico` | Root layout. Metadata text is pre-pivot copy but Phase 2 owns the rewrite. |

> Surprise / explicit decision: `useAgentObservations`, `api/agent/observations`, and `RunDetail*` are tempting to keep "for Phase 2" because Phase 2 talks about HITL forms and live runs. **Burn them anyway.** Phase 2 will rebuild the observations and run-detail UIs against the new product surface; cherry-picking pre-pivot React onto a fresh Phase 2 frame is the kind of refactor-by-survival the project has been told not to do. The `agent_observations` Postgres table + the rova-agent Python writer stay; only the Next.js callers are pre-pivot.

---

## Recommended commit shape for the next step (slice 2a, step 2+)

Four commits. Each individually `npm run build` green at HEAD, in order:

### Commit 1 — `phase-2-slice-2a: redirect auth callback to /audits` (untangle)

- Edit `app/src/app/auth/callback/route.ts:47` — change `${origin}/` → `${origin}/audits`.
- Touches one line in one file.
- Build green: live audits route exists.
- Reasoning: this is the only ordering constraint that prevents the marketing burn from leaving auth in a 404 state.

### Commit 2 — `phase-2-slice-2a: burn pre-pivot marketing surface`

- Delete `app/src/app/page.tsx`, `app/src/app/about/`, `app/src/app/blog/`, `app/src/app/components/waitlist-form.tsx`, `app/src/app/api/waitlist/`. Do **not** delete `handoff-styles.css` — it's `@import`-ed by `globals.css` and Phase 2 design may consume the CSS variables.
- Delete `app/e2e/{landing,landing-revamp,rebrand}.spec.ts`.
- Add a 6-line stub `app/src/app/page.tsx` that does `redirect('/audits')` from `next/navigation` (if the team prefers `/` → `/audits` over `/` → `/login`; this matches Commit 1's choice). Optional — Next.js will return 404 on `/` if no `page.tsx` exists, which is acceptable for single-tenant localhost. Pick one: stub-redirect (cleaner) or no-stub (smaller diff).
- Build green: nothing imports the deleted modules.

### Commit 3 — `phase-2-slice-2a: burn pre-pivot api routes + their callers`

- Delete `app/src/app/api/{accounts,action-center,agent,byok,creator,goals,jobright,jobs,profile,runs,skills,test,tools,user}/` (15 subtrees). Note: `api/auth/`, `api/career-ops/`, `api/health/` stay.
- Delete `app/src/components/{creator,dashboard,runs}/`, `app/src/hooks/` (entire dir).
- Delete `app/src/lib/{ai,auth,bluesky,byok,dev-auth,facebook,goal-templates,goal-wizard-types,insights,instagram,jobright-mock,linkedin,litellm,preview-mode,rova-agent-client,social,twitter}.ts` and `app/src/lib/{pattern-bank,prompts,scoring}/`.
- Delete `app/e2e/{api-health,accounts,action-center,approvals,dashboard,goal-creation,goal-wizard,settings-delete,settings-usage-strip}.spec.ts`, `app/e2e/jobright/`, `app/e2e/goalrunner/`.
- Edit `app/e2e/auth.spec.ts` — drop the `/dashboard` test block.
- Build green: live products import none of these.

### Commit 4 — `phase-2-slice-2a: burn pre-pivot SQL + scripts`

- Delete `app/src/lib/schema.sql`, `app/src/lib/migrations/`.
- Delete `app/scripts/{ingest-jobs.ts,drive-goal.js,cancel-phantom-runs.js}`.
- Delete `scripts/fire_career_goal.py`.
- Edit `app/package.json` — drop the `"ingest:jobs"` script line.
- Build green: nothing references these.

### Commit 5 — `phase-2-slice-2a: NORTH-STAR Phase 2 tracker tick`

- Tick the `[ ] Pre-pivot routes fully retired.` box in `NORTH-STAR.md` §Phase tracker.
- Bump last-update date.
- One-line commit.

> The "burn-safe" list is large enough that splitting into commits 2–4 (rather than one mega-commit) gives the reviewer a chance to catch any incremental break. Each of 2/3/4 builds green independently because the burn-safe set has zero live inbound.

---

## Top 3 surprises

1. **`auth/callback` redirects to `/`** — Slice 1a wired Supabase auth, and the callback's success target is the marketing page. No code-level reason it has to be `/`; it's the only ordering tangle, and it's a one-line fix. Without surfacing it, a naive marketing-burn commit puts post-login users at a 404. (Confirmed by reading the route at HEAD.)
2. **`app/src/app/jobright/`, `creator/`, `goalrunner/` are already gone.** The brief and `CLAUDE.md` "What's superseded" both list them as pending, but Phase 0 already burned the `app/src/app/*` UI tabs — only the *components* (`app/src/components/{creator,dashboard,runs}/`), *hooks* (`app/src/hooks/use{Action,Agent,Approvals,Preview,User}*`), and *api routes* (`app/src/app/api/{creator,jobright,goalrunner-adjacent,...}/`) remain. The burn set is a *fan-in graph* anchored at API routes, not a UI subtree.
3. **`app/src/lib/litellm.ts` is the duplicate egress** — the live LiteLLM path goes `app/src/app/api/career-ops/run/route.ts` → `child_process.spawn(rova-agent venv python)` → Python `system/llm.py` → LiteLLM proxy. The Next-side `lib/litellm.ts` is a separate, unused-by-live-products egress that exists only to serve the pre-pivot Next routes. Burning it is correct, but worth flagging because Phase 2 may briefly think the engine talks to LiteLLM via this file (it doesn't).

Honorable mention: `app/scripts/ingest-jobs.ts` is shared between the CLI (`npm run ingest:jobs`) and the API (`api/jobs/ingest/route.ts`). Both burn — but the package.json line is a tangle that must be deleted in the same commit as the script (otherwise `npm run ingest:jobs` references a missing file). Easy to miss.

---

## Recommended commit count + order for the burn step

**5 commits, in order:**

1. Untangle `auth/callback` redirect target (`/` → `/audits`).
2. Burn marketing surface (`page.tsx`, `about/`, `blog/`, `waitlist-form`, `api/waitlist/`, marketing e2e specs).
3. Burn pre-pivot api routes + their callers (api subtrees, components, hooks, lib pre-pivot files, e2e pre-pivot specs).
4. Burn pre-pivot SQL + scripts (`lib/schema.sql`, `lib/migrations/`, `app/scripts/`, root `fire_career_goal.py`, `package.json` script line).
5. Tick `[x] Pre-pivot routes fully retired.` in `NORTH-STAR.md`.

Each commit individually green at HEAD. Each is one logical scope. Reviewer can revert any one in isolation if it breaks a workflow we missed.
