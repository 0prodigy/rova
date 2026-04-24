# Rova — First-Time Customer Audit (2026-04-24)

**Auditor role**: a skeptical paying buyer clicking through Rova for the first time after reading "Your autonomous growth agent."

**Method**: source walk of `app/src/` pages + API routes. The product is running locally at http://localhost:3000 but Bash/WebFetch were denied in this sandbox; all findings are derived from reading the shipped code paths. Where a defect depends on runtime state (e.g. what empty state a new user actually hits) I cite the exact code branch.

**Baseline expectation** from `PRINCIPLES.md` §3: "No dead buttons. No TODO in shipped paths. One E2E per feature. Token + cost tracking visible on settings." §7 launch bar: F-07 + F-08 must run durably. That is the yardstick used below.

---

## 1. Landing page — `/` (app/src/app/page.tsx)

**Screenshot intent**: full page scroll — hero, How-it-works trio, Features grid, pricing teaser, final CTA + waitlist, footer.

**First-time impression**: the copy is on-message ("Your autonomous growth agent", "Set a goal. Rova plans, drafts, and executes"). The two hero features called out (LinkedIn Interview Agent F-07 / Instagram Collab Agent F-08) match the locked v1 scope. The CTA goes straight to `/dashboard`, not to sign-up — which assumes the visitor is already authed. There is a Razorpay+Stripe-implied "Start free trial" button, but no visible Sign-in entry in the nav.

### S1 — sale-killer
- **"Start free trial" button on the hero goes to `/dashboard`** (line 331) — which immediately bounces an unauthed user to `/login`. No sign-up screen, no "create account" flow is exposed from the landing page. A first-time visitor clicking the primary CTA lands on an empty login page with only a "Welcome back / Sign in with Google" button and no "new here? create account" affordance. *Fix*: make the hero CTA deep-link to `/login?intent=signup` and relabel to "Sign up free" / add explicit sign-up copy on the login page.
- **Nav has no "Sign in" link** — only "Get started" which goes to `/dashboard`. A returning user has no obvious way back in from the marketing page without knowing the URL. *Fix*: add a plain-text "Sign in" link next to "Get started" in nav.

### S2 — trust-killer
- **Footer says "Powered by Zernio"** (line 679). Per `00-mission.md`, Zernio is a partner, not our brand. Stating it on the landing page of a product supposedly called Rova weakens the story — either drop the line or move it to an Integrations page. *Fix*: remove from footer.
- **Footer "About / Blog" links are `href="#"`**, and Privacy/Terms too (lines 655-656, 667-668). For a product asking for a card on day-8, empty legal links are a straight-up abort signal for a cautious buyer. *Fix*: link to real (even skeleton) pages before accepting cards.
- **Social icons in footer are all `href="#"`** (line 685) — clicking the X, Instagram, LinkedIn, Bluesky icons does nothing. *Fix*: link to real handles or remove.
- **Pricing teaser says "Three paid plans — Launch, Growth, Scale. Start with a 7-day trial, card required"** — but later the CTA text is "Start free trial". "Free trial" + "card required" is a defensible combo, but the copy needs a unifying line (e.g. "7-day free trial, card-on-file, cancel anytime"). Users will get caught between expectations. *Fix*: tighten CTA copy to "Start 7-day trial".

### S3 — polish
- Hero mentions "LinkedIn, Instagram, X, Bluesky, and more in under 2 minutes" (line 80) — but only LinkedIn + Instagram are live. The platform-icon strip in hero shows all four with equal weight. *Fix*: dim X + Bluesky with a "soon" badge for honesty.
- Contact email is `hello@rova.so` — double-check this is a working mailbox before shipping.

---

## 2. Sign up / log in — `/login` (app/src/app/login/page.tsx)

**Screenshot intent**: login card centered on dark background, single "Sign in with Google" button.

**First-time impression**: Google-only auth. No email, no magic link, no sign-up mode toggle. Copy says "Welcome back" — for a first-time user it feels like the door to an existing club.

### S1
- **No email / password or magic-link option** — Google OAuth is the only way in. If the user doesn't want to use their Google identity (most b2b ICPs we target care about this), there is no path forward. Since Supabase auth is already wired, adding magic-link is a ten-minute job. *Fix*: add email magic-link fallback.
- **"Welcome back" wording presumes the user has an account** — no acknowledgement of first-time sign-up. *Fix*: detect absence of prior session and swap heading to "Create your Rova account".

### S2
- **No "Terms of Service / Privacy Policy" links are wired** (line 134 — text only, no hrefs). We explicitly say "By signing in, you agree to…" without giving the user anything to read. Legally brittle, emotionally worse. *Fix*: link to real terms.

---

## 3. Onboarding — `/onboarding` (Onboarding.tsx)

**Screenshot intent**: 2-step modal, step 1 platform tiles (LinkedIn/Instagram live, TikTok/X/FB "SOON"), step 2 goal tile grid.

**First-time impression**: it's a real 2-step wizard, data-driven, and it does activate a run at the end. Step-1 tiles correctly mark non-live platforms as SOON. Positive.

### S2
- **Step 1 copy promises "We import 90 days of performance history immediately"** (line 161). I can find no code path that actually ingests 90 days of history on connect — `insights` builds at insight-route time, and there is no immediate fetch-history hook on Zernio callback. This is an over-claim that will be caught the first time an insights screen stays empty. *Fix*: either wire the 90-day pull or soften copy to "You can import history later from Insights".
- **Step 2 goal options (`GOAL_OPTIONS`, line 8) use short IDs like "followers", "traffic", "awareness", "leads", "engagement", "thought"** — but the activate call (line 107-112) only sends `{ goal }` with that short ID as the single payload. The `/api/goals/activate` route (line 53-68) expects a `goal_type` (mapped to the canonical `grow_followers` / `increase_engagement` / `build_authority` / etc. enums). These short IDs will hit the fallback code path that stamps `goal_type: "user_defined"` and uses `"instagram"` as default platform. So the beautiful 2-step onboarding lands on an unconfigured user-defined goal every time. *Fix*: map short IDs → canonical `goal_type` enums before POST, and pass `platforms` + `description`.
- **No mention of brand voice, constraints, or goal targets in onboarding** — the agent runs blind. The "better" goal-creation flow (the goal-creation-modal) does have a quiz, but onboarding never uses it. *Fix*: route onboarding through the goal-creation-modal on step 2 (or port the quiz into onboarding).

### S3
- Goal tiles in onboarding don't match the 8 templates used everywhere else (no F-07 / F-08 options visible). The marquee features on the landing page are missing from the onboarding goal picker. *Fix*: include "Get interview calls" and "Land brand collabs" as explicit tiles.

---

## 4. Dashboard home — `/dashboard` (dashboard/page.tsx + handoff/Dashboard.tsx)

**Screenshot intent**: 3-column layout (observation feed / approval queue / proactive guidance + weekly target card). For a new user with no runs, the `NoGoalEmptyState` shows a centered "Dashboard is idle" card with CTA "+ Activate your first goal".

**First-time impression**: if the user finished onboarding (even with a broken goal_type), they will see an observation feed column with zero rows, the center card will show "Queue clear — agent is drafting more", and the right pane will show placeholder week-target numbers (0/1 — which renders "0/1 new followers · NaN% to weekly target"… see below).

### S1
- **Weekly target card divides by zero** (Dashboard.tsx lines 196-200): `weekTotal = target?.total ?? 1` is safe, but when `target` is undefined the copy reads "0 / 1 new followers · 0% to weekly target · Activate a goal to start tracking progress. Goal total in 24 days." The "Goal total in 24 days" string is hard-coded (line 202) and appears even when no goal is active. Showing a literal weekly-target dashboard with bogus numbers before the user has set any goal is the single worst trust-destroyer on the dashboard. *Fix*: hide the target card entirely when `target === undefined`.
- **"Agent log / queue / guidance" columns have no empty states for the case where agent service is running but produced nothing** — the page/component accepts the three arrays and just renders nothing if they're empty. The user sees three blank panes with headers like "Agent observation feed · live · thought → action → outcome" that are… not live. *Fix*: per-column empty state with "Waiting for first thought — expected ~30s after activation."

### S2
- **`useAgentAnalytics()` is called but its return is discarded** (line 12 in dashboard/page.tsx). Dead hook call → means either analytics was wired and then removed, or it's being invoked for a side-effect that isn't documented. Smells like leftover scaffolding. *Fix*: either consume the data or drop the call.
- **Dashboard "Approval queue" in the center column is not the same list as `/dashboard/approvals`** — the dashboard pulls from `useApprovals` with `status: "pending"`, but the approved/rejected actions from `approval-card.tsx` POST to `/api/agent/approvals/:id/approve|reject`. Fine — but the dashboard card has "Reject / Edit / Approve" buttons that only set local state (`onApprove(q.id)` → `setApproved(...)` — line 53 in Dashboard.tsx). Clicking Approve on the dashboard does **not** actually approve the action on the server; it just hides the card. The dashboard has a dead approve button. This is precisely the "dead button" PRINCIPLES.md §3 bans. *Fix*: wire dashboard's approve button to `useApprovals().approve(id)`.

### S3
- "Week target" pace note says "Activate a goal to start tracking progress" but also shows "0 / 1 new followers" as if we were already tracking. Pick a lane.

---

## 5. Connect account — `/dashboard/accounts`

**Screenshot intent**: 14-platform grid, gated by "Zernio API Key Required" card on first load.

**First-time impression**: the gating is honest — if the user has no Zernio key, they see a clean CTA to Settings. After key, 14 tiles show. LinkedIn + Instagram are live, the other 12 show coming-soon with a notify-me modal.

### S1
- **Per-user BYO Zernio key is a sale-killer for most buyers.** The buyer is being told to "Get your key at zernio.com", which outs the partner immediately and turns Rova into a thin wrapper. Most paying customers will bounce here. This is a product-strategy issue, not a UI bug, but worth flagging: *Fix*: either ship with a shared/central Zernio account (agent-workspace mission §2 picks BYO, so this is a deliberate tradeoff, but the onboarding story needs to be explicit upfront — "you will need your own zernio.com key"), or front it with a "we set this up automatically" OAuth pass-through.

### S2
- **"Connected 0 of 14 platforms · LinkedIn + Instagram live"** copy (line 304) is factually correct but marketing-incorrect: users expect to see the 14 platforms Rova claims, and the header tells them 12 are inoperable. Rephrase as "2 platforms live today — 12 more rolling out" and move the coming-soon count away from the header number. *Fix*: soften header copy.
- **PLATFORM_REGISTRY lists 14 platforms, but the onboarding flow only surfaces 5** — so the accounts page shows more platforms than onboarding, which will confuse the user about what "really" is supported. *Fix*: unify the list.

### S3
- Refresh-all button (line 307) sits to the right and re-fetches Zernio accounts — fine but unlabeled as to what it does. *Fix*: add tooltip.

---

## 6. Create a goal — `/dashboard/goals` + goal-creation-modal

**Screenshot intent**: goals index with Active/Paused/Template sections, then the 2-step creation modal (type → configure + AI quiz).

**First-time impression**: `/dashboard/goals/new/[slug]` is a **dead route that redirects to `/dashboard/goals`** (goals/new/[slug]/page.tsx: `redirect("/dashboard/goals")`). Any agent / deeplink / blog post linking to a specific goal type lands on the index.

Goals page itself is strong: 8 templates, custom goal, platform badges, progress bar, edit/pause/archive. The creation modal is a **real 2-step wizard** with an AI quiz that calls `/api/goals/quiz` (Gemini-backed with a 5-question fallback) — quiz answers are captured and persisted via `/api/goals/activate` `params.quiz_answers`.

### S1
- **`/dashboard/goals/new/[slug]` is a stub** (entire file is `redirect("/dashboard/goals")`). The brief literally asks whether this is a wizard. It's *not* a route — it's a 5-line redirect. The wizard exists inside a modal triggered by Zustand UI store. A user who pastes a share link for `/dashboard/goals/new/get_interviews` gets dumped on the goals list with nothing preselected. *Fix*: make the slug route open the modal with the slug preset, or delete the route entirely.

### S2
- **Max 3 active goals (line 184: `disabled={activeGoals.length >= 3}`)** is never explained in the UI — the button silently disables with no tooltip. *Fix*: add "3 / 3 active goals · archive one to add more" tooltip.
- **Quiz is opt-in** (user must click "Get personalized questions") and the agent can activate without the quiz. If the principle is "agent needs context to work well", this should be a soft-gate with a clear prompt, not a hidden button. *Fix*: auto-generate the quiz on step 2 load when description is non-empty.
- **Quiz fallback is generic** (current_baseline / target_audience / niche / content_style / constraints) regardless of goal type. The Gemini prompt does differentiate per goal, but when Gemini fails we land on generic. *Fix*: ship goal-type-specific fallback templates for the two live goals (F-07, F-08) at minimum.
- **GOAL_TEMPLATES in the modal (8 items) overlap but differ from the 6 GOAL_OPTIONS in onboarding** — IDs, titles, and counts all drift. Users who go back and forth will see different offerings. *Fix*: one source of truth in `/lib/goal-templates.ts`.

### S3
- Edit panel does not validate target value or timeframe coherence (e.g. 10 interview calls in 7 days would be flagged as impossible elsewhere). *Fix*: add sanity checks on submit.

---

## 7. Compose — `/dashboard/compose`

**Screenshot intent**: 2-tab pane (Improve Draft / Generate New), platform dropdown, textarea, approve/edit/regenerate buttons after generation.

**First-time impression**: this is a GPT-in-a-textarea. No media generation. No agent integration. No brand-voice pull unless the user has already run insights on a connected account. Platform dropdown is empty until the user has a connected account + completed insights. Approving pushes the result into the posts table as `pending_approval`.

### S1
- **No media generation anywhere** — the landing page promises "drafts, and executes" and "Agent capabilities", but Compose is text-only. PRINCIPLES.md §v1-scope explicitly lists F-04 / F-05 / F-06 (image/video/avatar) as "UI present, backend deferred" — but the Compose page has *no* UI for image/video either (not even a disabled "Generate image" button). The expectation gap from the landing page is real. *Fix*: add disabled "Generate image · coming soon" button so the product story is visible.
- **"Edit" button after generation is a dead button** (compose/page.tsx line 390-393): `<Button size="sm" variant="secondary"><Pencil size={14}/>Edit</Button>` — no onClick handler. Clicking it does nothing. This is the textbook PRINCIPLES.md violation. *Fix*: wire to inline-edit of `generatedVersions[i].content`.

### S2
- **Platform dropdown shows "No accounts connected" only when `accounts.length === 0`; otherwise it silently uses the first account even if insights are incomplete** (lines 40-44) — the LLM call will then run with a missing/weak persona and produce generic output. *Fix*: surface a warning if no persona is available for the selected platform.
- **Approve button writes to `posts` table but doesn't link to goal** — posts flow independent of the goal-driven agent loop. This is the classic "two product lines" anti-pattern: the agent has its own `approval_queue` and `agent_observations`, while compose uses a separate `posts` pipeline. First-time users will never understand which approve-button matters. *Fix*: unify on `/dashboard/approvals` and emit any user-created draft as an `approval_queue` row.

### S3
- No character counter for platform limits (Twitter 280, LinkedIn 3000). *Fix*: add counter per-platform.

---

## 8. Approval queue — `/dashboard/queue` vs `/dashboard/approvals`

**Screenshot intent**: two separate pages exist. Sidebar links to `/dashboard/approvals` (new, agent-driven). `/dashboard/queue` is the legacy posts-table queue.

**First-time impression**: this is the most glaring split-brain in the product. Sidebar "Approval queue" → `/dashboard/approvals` (pulls from `approval_queue` table via `/api/agent/approvals`). But `/dashboard/queue` still exists and pulls from `/api/posts` — a parallel workflow fed by the Compose page. They share no data.

### S1
- **Two approval queues that don't speak to each other.** A user who approves a post in `/dashboard/queue` will see it sit in `approved` there but never appear in `/dashboard/approvals` (or vice versa). The agent's F-07/F-08 approvals route through `approval_queue`; the manual compose flow routes through `posts`. There is no unified "here is everything waiting for you" view. For a product selling "one-click approval queue" (landing hero), this is a credibility bomb. *Fix*: delete `/dashboard/queue` or hard-redirect it to `/dashboard/approvals`, and port the compose flow to emit approval_queue rows.
- **Empty state on `/dashboard/queue` says "Posts from AI generation and recommendations will appear here"** — but recommendations are no longer surfaced in the new IA (nav goes to approvals), and compose is the only input. Misleading. *Fix*: remove or reword.

### S2
- **Pending posts Approve button on `/dashboard/queue` only marks status → approved; actual publishing needs a second click** on the Ready-to-Publish card. No user will understand the two-step, especially when the agent-driven `/dashboard/approvals` flow auto-sends. *Fix*: single-click "Approve & Publish" toggle.

### S3
- Platform badge on queue page hard-codes only "x" or "Bluesky" rendering (line 166-167, 219-220) — LinkedIn / Instagram posts would show nothing. *Fix*: use `platform` name directly.

---

## 9. Pricing — `/dashboard/pricing`

**Screenshot intent**: 3 tier cards (Launch / Growth / Scale) with currency pill (INR/USD) and billing-cycle toggle (monthly / yearly). Trial badge on Launch.

**First-time impression**: this is the best-polished page. Currency geo-routing, trial logic, Razorpay-for-INR + Stripe-disabled-for-USD gate modal, monthly/yearly toggle with "2 months free" label. Create-order route validates tiers, rejects legacy names with a helpful hint.

### S1
- **USD buyers cannot check out.** `stripeDisabled` is on by default (per the env gate), and the USD gate modal only offers "Switch to INR" or wait. A USD buyer who wants to try Rova must either choose INR (which will probably decline their card) or give up. For an English-language landing page targeting global creators, this is a gigantic leak. *Fix*: wire Stripe. If not shippable, surface a waitlist signup inside the gate modal so we at least capture the lead.

### S2
- **"7-day trial" story is inconsistent**: hero says "Start free trial" (no duration), landing pricing teaser says "7-day trial", pricing page says "7-day trial on Launch — card on file, no charge until day 8" and "Cancel any time before day 8 and you pay nothing". The only plan with a trial is Launch; Growth and Scale have no trial CTA, but their cards still read "Start 7-day trial" via the generic TierCard component. Need to verify TierCard shows different CTA text for non-trial plans. *Fix*: audit `TierCard.tsx` to ensure only Launch says "Start 7-day trial".
- **Current plan detection maps only `launch | growth | scale`** (line 25-28) — if a user has an old "starter" subscription from a previous migration, `currentPlanId` is null and they see upgrade buttons on every tier as if they had no plan. *Fix*: migrate legacy tiers or show an "Unknown legacy plan — contact support" state.
- **Razorpay flow calls the legacy `/api/payments/create-order` endpoint** (one-time order, line 60) — which the route file itself flags as "LEGACY, new code should use POST /api/payments/razorpay/create-subscription". Trials especially shouldn't run through a one-time order. First paying customer will hit a renewal bug. *Fix*: migrate the pricing page to the subscription endpoint.

### S3
- No prorated-upgrade messaging when a user on Launch clicks Growth. *Fix*: add "you'll be charged the difference".

---

## 10. Settings — `/dashboard/settings`

**Screenshot intent**: three cards — Zernio API key, Profile, Account actions.

**First-time impression**: Zernio key input is prominent (good — it's the gate). Display-name + email fields. Sign out + Delete Account buttons.

### S1
- **"Delete account" button has no onClick handler** (line 189: `<button className="btn red-outline sm">Delete account</button>`). Clicking it does nothing. This is a literal dead button on a page that a paying user will absolutely try to use during cancellation. *Fix*: wire to a confirm modal + `DELETE /api/user`.
- **Per PRINCIPLES.md §3 "Token & cost tracking visible on the user's settings page"** — Settings has zero token/cost surface. Usage is hidden at `/dashboard/agent/usage` (not linked from Settings, not in sidebar at all — only accessible via direct URL). The launch-bar requirement is unmet from where buyers look. *Fix*: embed the 30-day tokens + USD KPI strip from `useAgentUsage()` directly into Settings.

### S2
- **Brand voice / auto-approve / safety settings not present** — page sub says "Connections, brand voice, approval modes, safety" but the UI ships only Zernio key + display name + sign out. Classic over-promised sub-header. *Fix*: reword sub to what's actually on the page, or ship the missing panels.
- **No billing management link** — `/dashboard/settings/billing` exists but is an empty-state that punts to `/dashboard/pricing`. No way to see next invoice, cancel subscription, or update card from Settings. Paying customers will find this infuriating. *Fix*: either move Razorpay portal link here or flesh out billing.
- **"Update Key" button only hides the current-key UI and shows the input again** (line 122) — it does NOT actually invalidate the saved key. The Save flow posts a new key which overwrites. Functionally correct, but a user who hits Update and then navigates away has an inconsistent local state. *Fix*: explicit "Replace key" verb.

### S3
- Email field is disabled with no explanation. *Fix*: add helper "Email is managed through Google Sign-In."

---

## Cross-cutting defects (touch multiple pages)

### S1
- **Dashboard sidebar no longer lists Compose.** Users who connected in onboarding, activated a goal, and want to write a one-off post cannot find the Compose page from the nav. It exists at `/dashboard/compose` but is orphaned. *Fix*: add to sidebar or surface from Dashboard CTA.
- **Two parallel "approval" systems** (posts + approval_queue) as noted in §8 — this is strategic and leaks through every page that says "approve".

### S2
- **`@ts-nocheck` + `eslint-disable` at top of many dashboard files** (layout.tsx, Dashboard.tsx, Onboarding.tsx, goals/page.tsx, goal-creation-modal.tsx). Ships runtime bugs that the compiler would have caught (e.g. the onboarding short-ID → goal_type mismatch above would have been flagged by a typed payload). *Fix*: remove suppressions file-by-file; fix the types.

---

## Bottom line

Rova's landing page is genuinely good, and the pricing page is genuinely good. Everything between them is a half-wired patchwork of two product generations — a legacy "post scheduler" (posts table, queue page, compose page, recommendations) and the real product ("agent-first", goals + approval_queue + agent_runs). First-time users will hit the legacy surfaces, bounce off dead buttons, and never reach the working agent loop.

---

## TOP 10 BLOCKERS FOR LAUNCH

| # | Page | Defect | Severity | Fix |
|---|------|--------|----------|-----|
| 1 | `/dashboard` | Weekly-target card renders "0 / 1 new followers" with "Goal total in 24 days" even when no goal is active — trust-destroying first-impression fake data | S1 | Hide target card when `target === undefined` |
| 2 | `/dashboard` | Approve button on dashboard approval cards only hides the card locally, never calls the server approve endpoint | S1 | Wire to `useApprovals().approve(id)` |
| 3 | `/dashboard/settings` | "Delete account" button has no onClick handler | S1 | Wire confirm modal + `DELETE /api/user` |
| 4 | `/onboarding` → activate | Onboarding sends short-ID goal that `/api/goals/activate` doesn't understand → every onboarding creates a `user_defined` goal with `instagram` default platform, regardless of what the user picked | S1 | Map short ID → canonical `goal_type` + pass `platforms` + `description` |
| 5 | `/dashboard/queue` vs `/dashboard/approvals` | Two parallel approval queues that don't share data — kills the "unified inbox" promise | S1 | Delete `/dashboard/queue`, route compose flow into `approval_queue` |
| 6 | `/dashboard/compose` | "Edit" button on generated post is a dead button; no media gen UI (even as "Coming soon") | S1 | Wire Edit; add disabled image/video buttons |
| 7 | `/dashboard/pricing` | USD buyers cannot check out — Stripe gate modal offers no waitlist capture, just "switch to INR" | S1 | Wire Stripe or capture USD waitlist email |
| 8 | `/dashboard/settings` | Token/cost tracking missing from Settings (PRINCIPLES.md §7 launch-bar requirement unmet) — it's hidden at `/dashboard/agent/usage`, not linked anywhere | S1 | Embed 30-day tokens+USD KPI strip + sidebar link |
| 9 | `/` landing | "Start free trial" hero CTA → `/dashboard` → forced login, no sign-up path, no nav "Sign in" link, TOS/Privacy all `href="#"` | S1 | Deep-link to `/login?intent=signup`; wire legal links |
| 10 | `/dashboard/accounts` | BYO Zernio key UX outs the partner and gates the entire product on a third-party signup — most buyers will bounce here | S1 (strategic) | Either make it explicit pre-signup, or front a managed-OAuth pass-through |

---

*Audit authored by orchestrator on 2026-04-24. Next review: after the Top-10 blockers are closed.*
