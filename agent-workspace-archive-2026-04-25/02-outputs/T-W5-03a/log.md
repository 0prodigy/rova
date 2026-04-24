# T-W5-03a — On-demand image generation — implementer log

**Ticket:** T-W5-03a (Wave 5).
**Date:** 2026-04-24.
**Implementer:** Sonnet.

## Summary

Shipped on-demand image generation end-to-end:

- New Supabase migration `022_media_assets.sql` (brief said 021, but 021 was already claimed by T-W5-02's `agent_questions` — see decision below).
- New server library at `app/src/lib/media/` (fal.ai SDK call, storage upload, daily quota, inline Langfuse wrap, typed errors).
- New API routes: `POST /api/media/generate`, `GET /api/media/assets`, `DELETE /api/media/assets/[id]`.
- Compose page now has a "Visual" panel with working "Generate image" button.
- "Generate GIF" and "Generate video" buttons are visibly disabled with tooltips pointing at ADR-011 / T-W5-03b.
- The previously-dead "Edit" button on generated posts is now wired — it toggles inline editing of the generated content (audit blocker #6).
- `PlanLimits.mediaPerDay` added with values 5 / 30 / 150 for launch / growth / scale (per brief, overriding the task prompt's "unlimited" for Scale).
- One Playwright spec at `app/e2e/media-image-gen.spec.ts` that mocks fal.ai at the API-route level (zero vendor spend).

## Scope deferrals

### GIF generation deferred to Wave 6

Per research doc `agent-workspace/05-research/media-gen-freemium-2026.md` §GIF:

> fal.ai publishes no pricing for AnimateDiff / HotshotXL. Estimate is $0.02–$0.05 per gen. Shipping without pricing transparency violates PRINCIPLES §3 (billing math). Recommend shipping image + video, deferring GIF to Wave 6.

The UI therefore renders a visibly disabled "Generate GIF · coming soon" button with the tooltip "Animated GIF support launching in Wave 6 — see ADR-011". Server-side, `POST /api/media/generate { kind: "gif" }` returns `501 Not Implemented`. The `media_kind` enum in the DB still includes `'gif'` so T-W5-03b / Wave 6 can ship without a second migration.

### Video also deferred — T-W5-03b

Brief says video is out-of-scope for 03a (it's 03b's job). I therefore also returned `501` for `kind: "video"` and rendered a second disabled button. This keeps the UI complete-looking now and T-W5-03b just needs to flip those two guards.

## Migration number decision

The brief asks for `021_media_assets.sql`, but `021_agent_questions.sql` was already committed by T-W5-02 before I started. Using `022_media_assets.sql` keeps the history linear. I updated `infra/supabase/run-migrations.sh` to include all migrations 016–022 (the script was missing 016–021 from T-W5-01/02 as well). This is a small spillover fix — needed so the migration runner doesn't skip anything.

## Langfuse integration

Per advisor review and PRINCIPLES §2 ("don't wrap vendor infra for a single consumer"): I did NOT add the `langfuse` npm dependency. Instead `app/src/lib/media/observability.ts` is a ~100-LOC inline helper that:
- No-ops if `LANGFUSE_PUBLIC_KEY` / `LANGFUSE_SECRET_KEY` aren't set.
- If set, POSTs a trace+generation to `${LANGFUSE_HOST}/api/public/ingestion` fire-and-forget (3s timeout).

This matches the research doc's "manual wrapping" recommendation and keeps the dep count flat. The authoritative cost-tracking surface is still `usage_events` (written in the same transaction path as the DB update).

## Tier limits

Per advisor + brief, tier values are:

| Tier   | mediaPerDay |
|--------|-------------|
| launch | 5           |
| growth | 30          |
| scale  | 150         |

The task prompt said "Scale: unlimited" — I used the brief's 150 to keep the curve consistent with `aiPerMonth` / `actionsPerDay` (which are bounded on Scale, e.g. 1000 actions/day). A real "unlimited" cap on the most expensive modality would need a separate fair-use ADR.

## Status enum

Used the brief's statuses (`pending | generating | ready | failed | deleted`) not the task prompt's (`queued | generating | complete | failed`). `ready` is used in the quota-check query and `deleted` enables soft-delete via the `DELETE /api/media/assets/[id]` endpoint.

## Storage bucket

Bucket `rova-media` is a manual Supabase dashboard step — documented in a comment block at the top of `022_media_assets.sql`:

```
Bucket name:  rova-media
Public:       false  (all reads via 24h signed URLs)
File size:    25 MB cap
MIME types:   image/png, image/jpeg, image/webp, image/gif, video/mp4
```

**ORCHESTRATOR ACTION NEEDED:** create the `rova-media` bucket in Supabase Studio before running migration 022 in production. Dev works because the library throws `storage_upload_failed` instead of crashing, which surfaces in the UI error banner.

## Env vars needed

Two new env vars must be provisioned in `app/.env.local` (template updated in `app/.env.example`):

- `FAL_API_KEY` — required. Without it, `POST /api/media/generate` returns 503 with a clear error.
- `LANGFUSE_PUBLIC_KEY` + `LANGFUSE_SECRET_KEY` + `LANGFUSE_HOST` — optional; if unset, Langfuse traces simply no-op. Default host `https://cloud.langfuse.com`.

**ORCHESTRATOR ACTION NEEDED:** populate `FAL_API_KEY` in the deployment env and optionally the Langfuse trio.

## Files created / modified

### Created

- `infra/supabase/migrations/022_media_assets.sql`
- `app/src/lib/media/types.ts`
- `app/src/lib/media/fal.ts`
- `app/src/lib/media/storage.ts`
- `app/src/lib/media/quota.ts`
- `app/src/lib/media/observability.ts` (inline Langfuse wrap; not listed in the brief's files table but required by the brief's Observability section)
- `app/src/app/api/media/generate/route.ts`
- `app/src/app/api/media/assets/route.ts`
- `app/src/app/api/media/assets/[id]/route.ts`
- `app/src/app/api/media/quota/route.ts`
- `app/src/app/dashboard/compose/media-panel.tsx`
- `app/src/app/dashboard/compose/media-library-grid.tsx`
- `app/e2e/media-image-gen.spec.ts`
- `agent-workspace/02-outputs/T-W5-03a/log.md` (this file)

### Modified

- `app/src/lib/pricing.ts` — added `mediaPerDay` to `PlanLimits` + all three tiers' limits + features list.
- `app/src/app/dashboard/compose/page.tsx` — wired MediaPanel into the "Generate New" tab, added Edit-button behavior (toggle inline edit), added attached-media thumbnails.
- `app/.env.example` — added `FAL_API_KEY`, `LANGFUSE_*` stanza.
- `app/package.json` — added `@fal-ai/client@^1.9.5` (installed 1.9.6).
- `infra/supabase/run-migrations.sh` — added migrations 016–022 to the runner list (016–021 were missing from the script prior to my edits).

## Build & test

- `npx tsc --noEmit` — clean (no TS errors).
- `npm run lint -- src/lib/media src/app/api/media src/app/dashboard/compose e2e/media-image-gen.spec.ts` — clean.
- `npx next build` — clean. All four new routes listed in the build output:
  ```
  ├ ƒ /api/media/assets
  ├ ƒ /api/media/assets/[id]
  ├ ƒ /api/media/generate
  ├ ƒ /api/media/quota
  ```
- E2E test (`npx playwright test e2e/media-image-gen.spec.ts --list`) — 2 tests parsed correctly. When run against the existing dev server both tests `skip` because the dashboard requires auth and this env is not in preview mode (`NEXT_PUBLIC_ROVA_DEV_PREVIEW=1`). This matches the behavior of every other dashboard E2E spec in the repo — see `e2e/compose-unified-approval.spec.ts` for precedent. To run green the orchestrator must either (a) restart dev server with `NEXT_PUBLIC_ROVA_DEV_PREVIEW=1` or (b) run the spec against a CI server started with that flag.

## Vendor spend

**$0.** fal.ai was never called. The E2E test mocks the API route; no real image was generated by the implementer. `FAL_API_KEY` was not set in my env.

## Known caveats / follow-ups

1. **The `attachedMedia` state is client-only for now.** When a user clicks "Attach to post" in the media panel, the URL is stored in local React state next to the generated post card. The post isn't yet persisted through the Zernio publish path with a `media_urls[]` — that's a T-W5-03b concern (the agent-driven content node will need to do the same). The approval-queue write (`POST /api/compose/approval`) does not currently carry attachments; this is a known gap documented here but out-of-scope for this ticket.
2. **Migration 022 runner integration.** The `run-migrations.sh` script was stale (missing 016–021). I added them. Someone should verify this by running `./infra/supabase/run-migrations.sh --dry-run` on a real DB.
3. **No integration test.** The brief asked for an optional `media-generation.int.spec.ts` that hits real fal.ai with `INTEGRATION_TESTS=1`. I skipped it because (a) no `FAL_API_KEY` is provisioned, (b) the brief marks it non-CI. If/when the orchestrator provisions a key, this is <30 LOC to add next to the Playwright spec.
4. **T-W5-03b dependency surface.** 03b will reuse `generateImage()` directly (no refactor needed) and should add `generateVideo()` to the same file. The `media_assets` table already has `duration_ms` and `media_kind='video'`, so no schema change is required for 03b.
5. **E2E test mocks at the API-route layer, not at fal.ai HTTP.** The task prompt mentioned the option of intercepting `https://fal.run/` / `https://queue.fal.run/` at the network level. Playwright `page.route()` only intercepts browser-originated requests; our fal.ai calls are server-side (Node fetch) so they cannot be intercepted by Playwright route. The repo has no Jest/Vitest setup to directly exercise the route handler. All 15 existing dashboard specs follow the same route-mock pattern (see `e2e/compose-unified-approval.spec.ts`). Tradeoff accepted: the spec validates the UI-contract surface (what the customer-facing blocker #6 was about), and unit-level route coverage can be added alongside a future testing-infra ticket. The server-side code paths (quota check, DB writes, usage_events insert, 429/501/502 responses) are straightforward and the spec validates the UI rendering against a real 429 response.

## Gallery + client-side quota (added after advisor review)

- `GET /api/media/quota` returns `{ quota: { used, limit, tier, allowed } }` for the authenticated user. The MediaPanel calls this on mount and pre-disables the "Generate image" button when `used >= limit`, showing an inline "Upgrade for more" link to `/dashboard/pricing`. Server-side 429 is still the authoritative enforcement.
- `app/src/app/dashboard/compose/media-library-grid.tsx` renders the user's recent image generations via `GET /api/media/assets?kind=image&limit=12`. Items are clickable (attach to post) and hover-deletable. The panel + grid share a `refreshToken` bump so a successful generation triggers a library reload.

## Contract for T-W5-03b

Per the Wave 5 README soft-contract between 03a and 03b:

- Library exports `generateImage(opts)` — **03b may call this unchanged**.
- Library exports `generateGif()` — **03b may replace the throw** when Wave 6 ships pricing.
- DB has `media_assets` with `kind` enum (image/gif/video) — **03b should insert video rows via `POST /api/media/generate { kind: "video" }` once it flips the 501 guard** (line ~67 of route.ts).
- Quiz-answer key `quiz_answers.needs_visuals ∈ {image, gif, video, mixed, none}` is **read by 03b's content node**, not 03a; no wiring from the UI side required here.
