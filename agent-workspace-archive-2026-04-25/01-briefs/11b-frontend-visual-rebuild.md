# Brief 11b — Frontend visual rebuild to match handoff designs

**Model:** Sonnet (implementation). No thinking mode needed.
**Kind:** Single long-running implementer (do not fan out — all files live under `app/`, parallel edits would collide).

## Why this brief exists
Brief 11 shipped rebrand chrome (sidebar + landing page) but left `/dashboard` and the handoff's other screens (Analytics, Outreach, Trends, Onboarding, etc.) unrebuilt. User inspected the handoff and flagged the gap. Backend for those screens is scheduled for Waves 2–3, but the UI must be **fully browseable in dev with fixture data right now**, gated so production cannot accidentally expose fixtures.

## Inputs to read (in this order)
1. `/Users/prodigy/prodigy/social-agent/PRINCIPLES.md`
2. `/Users/prodigy/prodigy/social-agent/agent-workspace/04-decisions/000-decision-updates-2026-04-18.md`
3. `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/13-frontend-plan.md`
4. Every file under `/Users/prodigy/prodigy/social-agent/agent-workspace/03-context/rova-designs/`:
   - `Rova.html` (entry + wiring)
   - `styles.css` (source of truth for design tokens, typography, colours, motion)
   - `Icons.jsx` (icon set)
   - `Data.jsx` (fixture data — copy the shapes we need)
   - `Shell.jsx` (app shell)
   - `Dashboard.jsx` (main feed)
   - `Analytics.jsx` ("Performance & learning")
   - `Trends.jsx`
   - `Outreach.jsx`
   - `Onboarding.jsx` (2-step modal)
   - `Secondary.jsx` (additional pages)
   - `PostDetail.jsx`
5. `app/src/app/layout.tsx`, `app/src/app/dashboard/components/sidebar.tsx` (current state — you replace).
6. `app/src/app/globals.css` (extend with Rova tokens from `styles.css`).
7. `app/src/lib/pricing.ts` and `app/src/lib/platform-capabilities.ts` (already typed by briefs 12 and 13 — read, do not modify).

## Binding rules
- **Pixel-fidelity:** match the handoff's composition, spacing, and typography. Don't clone JSX internals — reimplement with our stack (React 19, TypeScript, Tailwind v4, Framer Motion, `next/font`).
- **Fonts:** add Fraunces (serif, display), DM Sans (sans, body), JetBrains Mono (mono, tags). Use `next/font/google` in `layout.tsx`; expose as CSS variables `--font-display`, `--font-sans`, `--font-mono` referenced by `globals.css`.
- **Dev-preview flag:** introduce `NEXT_PUBLIC_ROVA_DEV_PREVIEW`. When `"1"`, unauthenticated users can browse `/dashboard/**` and fixtures back every page. When unset/`"0"` (production), those pages behave as today (auth required; no fixture injection — backend data only). Implement this as a small `usePreviewMode()` hook + a server-side `isPreviewMode()` helper, and a `<PreviewBanner />` strip shown only when the flag is on ("DEV PREVIEW — fake data; flip NEXT_PUBLIC_ROVA_DEV_PREVIEW=0 before prod"). No stubs — real flag, real guard, real banner.
- **Fixtures:** live at `app/src/lib/fixtures/**`. Types come from a single `types.ts` shared with the real backend contracts (where those exist: e.g. `agent_observations`, `approval_queue`, analytics). When a real API exists but returns 500 in dev (common while migrations not yet applied), the page transparently falls back to fixtures **only if preview mode is on**.
- **Data shapes must match future backend contracts.** Mirror the row shapes from `infra/supabase/migrations/005_agent_runs.sql`, `006_agent_observations.sql`, `008_approval_queue.sql`, `009_usage_events.sql`. If a screen needs a shape the DB doesn't yet have, add it to fixtures but file a short migration-request note at `agent-workspace/02-outputs/11b/request-to-10.md` so the next migration lands.
- **Feature flags:** routes for agent execution (runs, usage, memory) show fixture-populated mock data in preview; in production they either hide or empty-state until Wave 2/3 wires them. No dead buttons — every button either does something (even if fixture-backed) or is explicitly disabled with a tooltip.
- **Respect existing typed contracts** from brief 12 (`lib/pricing.ts`) and brief 13 (`lib/platform-capabilities.ts`). Don't re-declare.
- **PRINCIPLES §3 feature-completeness** applies to UI: every page is fully designed, fully wired to fixtures or real data, responsive. No placeholder `<EmptyState />` copies that read "Coming soon" when the page has a design.

## Scope — pages to (re)build

Ordered from most-visible to least. Every page uses fixture data wrapped by `usePreviewMode()` / `isPreviewMode()` so real backend takes over the moment it's ready.

### 1. App shell (`dashboard/components/sidebar.tsx`, new `dashboard/components/top-bar.tsx`, `app/dashboard/layout.tsx`)
Match `Shell.jsx`. Left nav sections: WORKSPACE (Dashboard, Approval queue [count badge], Trends, Outreach, Audience, Analytics), AGENT (Memory, Settings). Status card at bottom: "ACTIVE · Monitoring N platforms · last action Xm ago · next check Ym" — read from fixtures. Top bar: goal progress pill (clickable to `/dashboard/goals/active`), search, bell, avatar menu. Keep the Rova wordmark icon block top-left.

### 2. Dashboard (`app/dashboard/page.tsx`) — "Good afternoon, {first_name}"
Match `Dashboard.jsx`. Three regions:
- **Agent observation feed** (center) — stream of THOUGHT / ACTION / OUTCOME cards with timestamps, platform tag, confidence level, CTA link. Infinite-scroll friendly list; fixture of ~20 rows.
- **Approval queue** (right, top) — up to 3 pending cards with preview, impact score donut, Approve / Edit / Reject.
- **Proactive guidance** (right, middle) — ACT NOW / THIS WEEK / WHEN READY cards (max 3).
- **This week target** (right, bottom) — numeric tracker + Agent note.

### 3. Analytics (`app/dashboard/analytics/page.tsx`) — "Performance & learning"
Match `Analytics.jsx`. Top KPI row: Saves · Week, Dwell time · Avg, New followers, Reach · Total (with +% vs last wk and sparkline). Middle: Goal progress donut with Agent note + Agent accuracy table (Last 5 posts). Bottom: "WHAT I LEARNED THIS WEEK" cards in agent voice.

### 4. Onboarding (`app/onboarding/page.tsx`, modal-in-layout)
Match `Onboarding.jsx`. Two steps:
- **Step 1 — Connect your platforms:** platform tiles reading from `platform-capabilities.ts` for the 14 platforms; live connect/disconnect reusing existing Zernio flow; "N platforms connected" footer; Continue CTA disabled until ≥1 connected.
- **Step 2 — Pick one goal:** 6 goal tiles (Grow follower count, Drive website traffic, Build brand awareness, Generate leads, Deepen engagement, Build thought leadership). Only two are currently active in backend (F-07 LinkedIn interviews branding + F-08 IG collabs). Out-of-scope goals render a `COMING SOON` chip and are unselectable.
- Opens automatically on first login (check `profiles.onboarding_complete`); otherwise accessible from Settings.
- `Activate agent` CTA calls `POST /api/goals/activate` (create if missing; the route may 500 today — catch + show success-ish toast in preview mode).

### 5. Approval queue (`app/dashboard/approvals/page.tsx`)
Full list view of pending cards. Filter by platform + type. Bulk approve/reject.

### 6. Trends (`app/dashboard/trends/page.tsx`)
Match `Trends.jsx`. Ranked trend cards with velocity badge, relevance score, suggested angle, "Use this trend" CTA.

### 7. Outreach (`app/dashboard/outreach/page.tsx`)
Match `Outreach.jsx`. Two sub-tabs: LinkedIn (F-07) and Instagram (F-08). Contact pipeline with stages (Discovered → Drafted → Queued → Sent → Replied → Interview). Per-contact drawer on click.

### 8. Audience (`app/dashboard/audience/page.tsx`)
Map `Secondary.jsx` "Audience" section → its own route. Audience intelligence dashboard: top content formats, topics driving saves/shares/comments, optimal posting windows, demographic shifts.

### 9. Memory (`app/dashboard/agent/memory/page.tsx`)
Map `Secondary.jsx` "Memory" section. List of stored learnings + corrections; delete button per row; "Periodic review" prompt.

### 10. Settings (`app/dashboard/settings/page.tsx` redesign)
Re-skin existing settings page; keep Zernio API key form (already works). Add: Brand & voice, Avatars (disabled "Coming soon"), Notifications, Data & privacy.

### 11. Post detail (`app/dashboard/posts/[id]/page.tsx`)
Match `PostDetail.jsx`. Full observation trail for one post: draft → approval → publish → outcome. Side panel with platform analytics from `getLinkedInPostAnalytics` / `getInstagramAccountInsights` where real, otherwise fixture.

### 12. Goals landing (`app/dashboard/goals/page.tsx` — rework existing)
List of goal types; active goals at top with progress donut; CTA `+ New goal` opens Onboarding Step 2 modal directly.

### 13. Usage (`app/dashboard/agent/usage/page.tsx`)
Token + action usage meter by day/week/month. Reads `/api/subscription/usage` (from brief 30); falls back to fixture in preview.

### 14. Runs (`app/dashboard/agent/runs/page.tsx` + `[id]/page.tsx`)
List of agent runs with status; detail page shows thought/action/outcome timeline (same cards as dashboard feed).

## Files you own
- `app/src/app/layout.tsx` — add fonts
- `app/src/app/globals.css` — extend tokens from handoff `styles.css`
- `app/src/app/dashboard/layout.tsx`
- `app/src/app/dashboard/components/*` — sidebar, top-bar, observation-card, approval-card, guidance-card, target-card, kpi-card, goal-progress-pill, preview-banner, goal-picker-modal, platform-connect-modal, etc.
- `app/src/app/dashboard/page.tsx`
- `app/src/app/dashboard/analytics/page.tsx`
- `app/src/app/dashboard/approvals/page.tsx` (brief 32 will later integrate real actions — keep the component library)
- `app/src/app/dashboard/trends/page.tsx`
- `app/src/app/dashboard/outreach/page.tsx`
- `app/src/app/dashboard/audience/page.tsx`
- `app/src/app/dashboard/agent/memory/page.tsx`
- `app/src/app/dashboard/agent/usage/page.tsx`
- `app/src/app/dashboard/agent/runs/page.tsx`, `[id]/page.tsx`
- `app/src/app/dashboard/posts/[id]/page.tsx`
- `app/src/app/dashboard/goals/page.tsx` (rework)
- `app/src/app/dashboard/settings/page.tsx` (reskin)
- `app/src/app/onboarding/page.tsx`
- `app/src/lib/preview-mode.ts` (client + server helpers)
- `app/src/lib/fixtures/**` — typed fixtures per screen
- `app/src/hooks/usePreviewMode.ts`
- `app/src/components/ui/**` — small primitives as needed

## Out of scope
- New migrations (file request notes only).
- `rova-agent/` Python service.
- `app/src/lib/pricing.ts`, `app/src/lib/platform-capabilities.ts` — read-only.
- `/api/**` routes unless the page legitimately needs a tiny shim (e.g. goal activation). Do not rebuild billing, Zernio, or accounts APIs.
- Backend for agent observation / approval queue / trends / outreach — those are Wave 2/3.

## Definition of done
- [ ] Fonts loaded via `next/font/google`; `Fraunces` / `DM Sans` / `JetBrains Mono` render across the app.
- [ ] `globals.css` carries every token from the handoff `styles.css`.
- [ ] `NEXT_PUBLIC_ROVA_DEV_PREVIEW=1` in local dev shows the full app with fixtures; setting it to `0` restores real-auth / real-API gates.
- [ ] `<PreviewBanner />` visible only when preview flag is on.
- [ ] All pages listed under Scope render at parity with the handoff screenshots (visual inspection of `styles.css` + JSX).
- [ ] One Playwright smoke test per major page loading each URL and asserting at least one handoff-specific string (e.g. "Performance & learning", "Pick one goal", "AGENT OBSERVATION FEED"). Location: `app/e2e/visual-rebuild.spec.ts`.
- [ ] `next build` green. `next lint` clean.
- [ ] Log at `agent-workspace/02-outputs/11b/log.md` with final file list + any migration requests filed.

## Return value
≤ 180 words: files changed, any screens you had to truncate or defer (with reason), any migration requests filed.
