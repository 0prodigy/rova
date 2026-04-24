# Brief 13 — 14-Platform Accounts Grid

## Model + thinking level
Sonnet, standard thinking.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/13-frontend-plan.md` §4
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/16-adapters.md`
- `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/zernio-sdk-ground-truth.md`
- Existing `app/src/app/dashboard/accounts/page.tsx`, `app/src/lib/zernio.ts`, `app/src/hooks/useZernio.ts`

## OSS inspiration
- `zernio-dev/latewiz` accounts page pattern (tile grid with status badges). Take layout idea.

## Scope
1. Rebuild accounts page as 14-tile responsive grid. Tile props: platform id, icon, display name, status (`connected`/`disconnected`/`coming_soon`), capabilities pills (post/dm/analytics).
2. `GET /api/adapters` endpoint — returns the capability matrix. Data source: Python rova-agent endpoint `GET /adapters/capabilities` (brief 21 provides), cached 10 min in Next.js; fallback to a local static snapshot file shipped with Next.js so page always renders even if rova-agent down.
3. Connect flow: click "Connect" on a live platform -> `GET /api/zernio/connect?platform=<p>` (existing). Coming-soon tiles: disabled button, tooltip `Adapter launching soon — join waitlist` (click opens modal with email capture reusing `/api/waitlist`).
4. Connected tile actions: "Refresh health" (calls `accounts/sync`), "Disconnect" (existing DELETE).
5. Section header summary: `X of 14 platforms connected · LinkedIn + Instagram live this week`.
6. Only LinkedIn + Instagram active in `REGISTRY`; other 12 flagged `coming_soon`.

## Out of scope
- Zernio OAuth plumbing (already exists).
- Per-platform post composer.

## Files to create/modify
- MOD `app/src/app/dashboard/accounts/page.tsx`
- NEW `app/src/app/api/adapters/route.ts`
- NEW `app/src/lib/adapters-snapshot.ts` (static fallback)
- NEW `app/src/app/dashboard/components/platform-tile.tsx`
- MOD `app/src/hooks/useZernio.ts` (add `listCapabilities()`)

## Contract
`GET /api/adapters` response:
```json
{ "platforms": [
  {"id":"linkedin","displayName":"LinkedIn","comingSoon":false,
   "capabilities":["post","dm","comment","like","follow","analytics_post","deeplink_connect"],
   "rateLimits":{"dm_per_day":50,"comment_per_day":30}},
  ...
]}
```

## Definition of done
- [ ] 14 tiles render with correct live/coming-soon state.
- [ ] Connecting LinkedIn via Zernio sandbox end-to-end works.
- [ ] Disconnect updates both Zernio + local `social_accounts`.
- [ ] "Coming soon" tiles cannot trigger a connect request (button disabled at DOM level).
- [ ] E2E test: signed-in user sees grid and can open connect URL for LinkedIn.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/13-accounts-14-platforms/log.md`
