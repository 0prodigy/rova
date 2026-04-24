# Brief 11 — Rebrand SocialClaw → Rova + New Route Scaffold

## Model + thinking level
Sonnet, standard thinking.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/13-frontend-plan.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/03-context/rova-handoff-readme.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/03-context/rova-designs/` (visual reference)
- `/Users/prodigy/prodigy/social-agent/app/AGENTS.md` (Next.js 16 notes)
- Existing `app/src/app/layout.tsx`, `app/src/app/page.tsx`, `app/src/app/dashboard/components/sidebar.tsx`

## OSS inspiration
- `langchain-ai/social-media-agent` (README layout + approval-queue metaphors — take the pattern, write our own UI).

## Scope
1. Grep + replace every `SocialClaw` literal -> `Rova`. Update `<title>`, OG tags, favicon references (keep file path), `package.json` name, README.
2. Landing page (`/`) — mirror visual tone of `rova-designs/` prototypes. Hero: "Your autonomous growth agent". Feature grid: LinkedIn Interview Agent, Instagram Collab Agent, Unified Inbox, Learns From You. Pricing section points to `/dashboard/pricing`. Keep waitlist CTA on landing.
3. Scaffold new route directories with page files that render the section header + empty-state placeholder. Do NOT wire data yet (briefs 24/25/31/32/33 own that):
   - `/dashboard/goals/f07/page.tsx`
   - `/dashboard/goals/f08/page.tsx`
   - `/dashboard/goals/new/[slug]/page.tsx`
   - `/dashboard/agent/runs/page.tsx`
   - `/dashboard/agent/runs/[id]/page.tsx`
   - `/dashboard/agent/usage/page.tsx`
   - `/dashboard/approvals/page.tsx`
   - `/dashboard/settings/memory/page.tsx`
4. Update sidebar navigation to include new routes (grouped sections: Overview, Goals, Agent, Content, Approvals, Settings).
5. Add shared components:
   - `AgentStatusPill`
   - `TierBadge`
   - `EmptyState`
6. Metadata: `metadata` export per page, consistent OG.

## Out of scope
- Data fetching for new routes (placeholder only).
- Approval queue and observation log UI (brief 31/32).
- Goal wizard interactivity (brief 33).
- Pricing page internals (brief 12).

## Files to create/modify
Modifications: `app/src/app/layout.tsx`, `app/src/app/page.tsx`, `app/src/app/dashboard/components/sidebar.tsx`, `app/package.json`, any file containing `SocialClaw`.
New: files listed in §Scope + components under `app/src/app/dashboard/components/`.

## Contract
- No dead links — every sidebar item resolves to a rendered page (placeholder allowed).
- All "Coming soon" features render a uniform `EmptyState` with tooltip explaining status.
- Respects Tailwind v4 tokens already present.

## Definition of done
- [ ] `grep -ri "SocialClaw" app/src` returns zero.
- [ ] All new routes render a server component with title + empty-state (no hydration errors).
- [ ] Landing page Lighthouse perf ≥ 90.
- [ ] One E2E (Playwright) visits landing + signs up + lands on dashboard.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/11-rebrand-frontend/log.md`
