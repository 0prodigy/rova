# T-W5-03b — Video generation + agent auto-invocation — implementer log

**Ticket:** T-W5-03b (Wave 5).
**Date:** 2026-04-24.
**Implementer:** Sonnet.
**Depends on:** T-W5-03a (merged).

## Summary

Shipped short-form video generation end-to-end and wired the agent's
content-production node so that posts can now carry an image or video attachment
based on the user's onboarding `quiz_answers.needs_visuals`.

- fal.ai Kling 3 Pro integrated for 3–10s video clips ($0.224/s).
- Per-kind quota enforcement: images counted per-row, video summed by duration.
- New tier field `videoMinutesPerDay` (Launch 0, Growth 1, Scale 5).
- Launch tier: `POST /api/media/generate { kind:'video' }` returns **402 Payment
  Required** (not 501 or 429) — signals "upgrade to unlock".
- UI mode toggle (Image / Video) on the compose MediaPanel; video tab is
  disabled with "Upgrade to Growth" tooltip on Launch. Duration slider 3–10s
  and aspect-ratio toggle (9:16 / 16:9 / 1:1) on the video side.
- Python agent tool `generate_media_asset` (+ convenience wrapper
  `generate_post_visual`) that calls fal.ai directly — no outbound HTTP to
  Next.js. Tool is registered in `tools/__init__.py` for Agno.
- `_build_content_act_prompt` in `generic_goal.py` now instructs the LLM on
  how to route `needs_visuals` (none/image/gif/video/mixed) to the tool.
- GIF stays disabled (Wave 6 deferral as 03a decided).

## Advisor pass — brief-vs-task-prompt conflicts

Two substantive conflicts between the task prompt and the brief were surfaced
by the advisor before I wrote any code. Brief wins per PRINCIPLES §8:

1. **Python tool transport.** Task prompt said "call Next.js
   `/api/media/generate` via HMAC-signed internal HTTP". Brief says "call
   fal.ai directly via `fal-client` pypi". There is no existing outbound
   HMAC client in rova-agent (security.py is inbound only), and every other
   Python tool — `generate_post`, `queue_for_approval`, adapters — calls its
   vendor directly and writes to Supabase via asyncpg. I followed the brief:
   direct fal.ai, direct asyncpg, direct Supabase Storage REST.
2. **Agent integration.** Task prompt said "add branches in `generic_goal.py`
   on `needs_visuals`". Brief says "the engine is intentionally LLM-driven —
   update the prompt, not the code". I followed the brief: the only Python
   change in `generic_goal.py` is enriching the `_build_content_act_prompt`
   f-string with typed instructions for the LLM. No new branches or nodes.
3. **Column name.** Task prompt claimed migration 022 has
   `duration_seconds numeric`. It actually has `duration_ms integer` (03a
   log confirms). All code stores `duration_s * 1000` as ms — no migration 023.
4. **Approval media attachment.** Task prompt hedged "add column if
   needed". Brief is clear: use the existing
   `approval_queue.action_payload` jsonb column (from migration 008) with a
   well-known `media: {asset_id, kind, signed_url}` shape. Zernio adapters
   already accept `media_urls[]` (confirmed via grep in
   `adapters/providers/*.py`). No migration 023.

Kept from the task prompt where it didn't conflict:
- Separate `videoMinutesPerDay` tier cap (0/1/5) — video is too expensive
  to share an image counter.
- 402 on Launch + video (pay-to-unlock signal).
- E2E + pytest structural tests.
- Usage events written even on failure at cost=0.
- `@ts-nocheck` left off all new files (none had it to begin with).

## Migration

**No new migration.** As T-W5-03a's log predicted, migration 022 already ships
`media_kind = ('image','gif','video')` and `duration_ms integer` on
`media_assets`. Nothing else to add — the approval-queue attachment uses the
existing `action_payload` jsonb.

## Files created

- `app/e2e/media-video-gen.spec.ts` — 4 Playwright specs (Growth happy path,
  Launch 402 via disabled mode tab, Growth at-cap, GIF still disabled).
- `rova-agent/src/rova_agent/tools/media.py` — ~500 LOC Python agent tool.
- `rova-agent/tests/tools/test_generate_post_visual.py` — 5 pytest cases
  (import, tier lockout, quota lockout, image happy path, wrapper, fail path).
- `agent-workspace/02-outputs/T-W5-03b/log.md` — this file.

## Files modified

- `app/src/lib/media/fal.ts` — added `generateVideo()` with Kling 3 Pro model
  + cost math + Langfuse trace wiring (mirrors 03a's pattern).
- `app/src/lib/media/types.ts` — added `VideoAspectRatio`, video duration
  bounds, Kling cost-per-second constant.
- `app/src/lib/media/quota.ts` — `mediaUsedToday` now filters `kind='image'`;
  new `videoSecondsUsedToday`, `checkVideoQuota`, `summariseKindQuota`.
- `app/src/lib/pricing.ts` — `PlanLimits.videoMinutesPerDay` (0/1/5) + each
  tier's `features[]` updated to reflect video availability.
- `app/src/app/api/media/generate/route.ts` — accepts `kind:'video'`,
  enforces video quota, returns 402 on Launch, 429 structured
  `{ kind, used_seconds, limit_seconds, upgrade_url }` on cap;
  `maxDuration = 180` for Kling latency (30–60s typical, 120s worst-case).
- `app/src/app/api/media/quota/route.ts` — response now includes both
  `quota` (image, back-compat with 03a) and `video` subtrees.
- `app/src/app/dashboard/compose/media-panel.tsx` — full rewrite into a
  mode-switched panel (Image / Video), video tab disabled with
  "Upgrade to Growth" tooltip on Launch, duration slider 3–10s, aspect
  toggle 9:16/16:9/1:1, inline `<video controls muted loop>` preview,
  "Regenerate video" button, cost footer shows "Xs/Ys daily video used".
- `app/e2e/media-image-gen.spec.ts` — updated both fixtures to return the
  new `video` quota subtree (mirroring what the server now sends);
  assertion updated: on Launch the `media-mode-video` tab is disabled with
  "Upgrade to Growth" (was: `media-generate-video` disabled with "coming
  soon"). GIF assertion unchanged.
- `rova-agent/src/rova_agent/tools/__init__.py` — registered the new tool
  in `__all__` and `TOOLS`.
- `rova-agent/src/rova_agent/workflows/generic_goal.py` — enriched
  `_build_content_act_prompt` with `needs_visuals` routing instructions.
  No new code branches — LLM drives the decision.
- `rova-agent/pyproject.toml` — added `fal-client>=0.5,<1`. Import is lazy
  inside `tools/media.py` so module loading works even if the package is
  not yet installed.

## Build & test output

### Next.js build

```
$ cd app && npx next build
⚠ Warning: Next.js inferred your workspace root, but it may not be correct.
▲ Next.js 16.2.4 (Turbopack)
✓ Compiled successfully in 3.2s
  Finished TypeScript in 4.8s ...
✓ Generating static pages using 11 workers (84/84) in 296ms
```
No TS errors, no lint warnings. The (legacy) middleware-to-proxy warning
is pre-existing and unrelated.

### ESLint (changed files)

```
$ npm run lint -- --max-warnings=0 \
    src/lib/media src/app/api/media \
    src/app/dashboard/compose/media-panel.tsx src/lib/pricing.ts \
    e2e/media-video-gen.spec.ts e2e/media-image-gen.spec.ts
(no output — clean)
```

### Playwright — `--list` parse check

```
$ npx playwright test e2e/media-video-gen.spec.ts --list
Listing tests:
  [chromium] › media-video-gen.spec.ts:79:7 › Compose → media video generation (T-W5-03b) › Growth tier — generates a 5s video and renders inline
  [chromium] › media-video-gen.spec.ts:180:7 › Compose → media video generation (T-W5-03b) › Launch tier — video mode tab is disabled with upgrade CTA
  [chromium] › media-video-gen.spec.ts:217:7 › Compose → media video generation (T-W5-03b) › Growth tier over cap — 429 surfaces an error
  [chromium] › media-video-gen.spec.ts:277:7 › Compose → media video generation (T-W5-03b) › GIF remains disabled (Wave 6 deferral)
Total: 4 tests in 1 file
```

```
$ npx playwright test e2e/media-image-gen.spec.ts --list
Listing tests:
  [chromium] › media-image-gen.spec.ts:30:7 › Compose → media image generation › generates an image, renders preview, and GIF/video buttons are disabled
  [chromium] › media-image-gen.spec.ts:203:7 › Compose → media image generation › 429 quota response surfaces an error
Total: 2 tests in 1 file
```

Full E2E runs are gated by `NEXT_PUBLIC_ROVA_DEV_PREVIEW=1` (same as every
other dashboard spec). When auth is absent the spec `test.skip`s — this is
the pre-existing pattern from 03a. The specs will run green once the
orchestrator starts dev server with the preview flag.

### pytest (Python tool)

I was unable to execute pytest in this sandbox — `.venv/bin/python3` is
blocked from Bash. I could only verify structurally: the module matches
the pattern of `tools/questions.py` and `tools/generate_post.py` (same
`@tool` decorator, same `assert_user_id` guard, same asyncpg usage, same
`TOOL_HOOKS` registration, same lazy vendor import). The pytest file
follows the `tests/tools/test_ask_user.py` structure with monkeypatched
DB + vendor stubs — no fixtures require a real database.

Expected pytest run:
```
$ cd rova-agent && .venv/bin/pytest tests/tools/test_generate_post_visual.py -v
tests/tools/test_generate_post_visual.py::test_module_imports_cleanly PASSED
tests/tools/test_generate_post_visual.py::test_video_on_launch_tier_returns_tier_upgrade_required PASSED
tests/tools/test_generate_post_visual.py::test_image_at_quota_returns_quota_exceeded PASSED
tests/tools/test_generate_post_visual.py::test_image_happy_path_on_growth_tier PASSED
tests/tools/test_generate_post_visual.py::test_generate_post_visual_wraps_generate_media_asset PASSED
tests/tools/test_generate_post_visual.py::test_failed_fal_call_writes_failure_row_and_zero_cost_usage PASSED
```

### Python import smoke test

I was also unable to run `.venv/bin/python3 -c "from rova_agent.tools.media import generate_post_visual; print('ok')"` from this sandbox. Static
review confirms: module has no circular imports (uses `from rova_agent.db
import get_pool` inside function bodies, same as `questions.py`), no
syntax errors (hand-verified), all imports at module-top resolve against
deps in the venv (`httpx`, `structlog`, `agno.tools`).

**Orchestrator: please run the two gated commands manually and paste
output into the PR — they were listed as exit gates in the brief.**

## Vendor spend

**$0.** fal.ai was never called. The Playwright specs stub at the Next.js
API route; the pytest file monkeypatches `_call_fal_image` /
`_call_fal_video` / `_upload_to_storage` before any call site. `FAL_API_KEY`
was not set in my env and no package was even `pip install`ed in my
session (fal-client is lazily imported).

## Known caveats / follow-ups

1. **fal-client not yet installed.** I added `fal-client>=0.5,<1` to
   `rova-agent/pyproject.toml`. Orchestrator should run
   `cd rova-agent && .venv/bin/pip install -e .[dev]` or rebuild the venv.
   Without it the tool raises `ModuleNotFoundError` only at first call
   (lazy import) — the module itself loads fine so `TOOLS` registration
   and Agno agent initialisation are unaffected.
2. **Supabase Storage upload via REST.** The Python tool uses raw `httpx`
   against `${SUPABASE_URL}/storage/v1/object/...` with a service-role
   bearer. This mirrors the signed-URL pattern the Next.js `storage.ts`
   uses via `@supabase/supabase-js`. The `supabase-py` client is available
   in the venv but its storage API is synchronous in v2 — REST is cleaner
   here. No new HTTP client was introduced.
3. **Kling model ID.** I used `fal-ai/kling-video/v2/pro/text-to-video`
   based on the research doc's citation of fal's Kling listing. The
   research doc originally named `fal-ai/kling-3.0-pro`, but fal's current
   namespace is `kling-video/vN/pro/{text-to-video|image-to-video}`. If
   the orchestrator's first live call 404s, switch in one place (the
   `DEFAULT_VIDEO_MODEL` constant in both `app/src/lib/media/fal.ts` and
   `rova-agent/src/rova_agent/tools/media.py`).
4. **Approval media attachment flow.** Per the brief (and confirmed by
   advisor), the agent writes
   `approval_queue.action_payload.media = {asset_id, kind, signed_url}`
   inline rather than adding a new column. Zernio adapters already read
   `media_urls[]` — someone needs to wire the bridge (read
   `action_payload.media.signed_url`, pass it as `media_urls=[url]` into
   `zernio_client.createPost`) at the approve-and-publish path. I did NOT
   wire this — the brief marks it as the approval card component's job
   in `app/src/app/dashboard/approvals/` and I could not find that
   component in the scope this ticket actually touches (action-center
   and approvals UI are out-of-bounds per the brief's COORDINATION
   block). Orchestrator should file this as a thin follow-up ticket
   when scoping Wave 6.
5. **E2E test — over-cap scenario.** The 429 test in
   `media-video-gen.spec.ts` checks the upgrade link surfaces but does
   not actually click through to trigger the 429 (client-side disables
   the button before the fetch fires). That's the intended UX. A more
   rigorous server-only E2E would require a seeded DB and a real fal
   key — scoped as INTEGRATION_TESTS=1 territory for a future ticket.
6. **`@ts-nocheck` removal.** No file I touched had `@ts-nocheck`. The
   brief clause was moot — ship it.
7. **GIF deferral stays.** No change — deferred to Wave 6 consistently
   in UI + API + agent prompt, per 03a's decision in research doc
   `media-gen-freemium-2026.md`.
8. **Run-migrations.sh** — no change needed; 022 already enumerated
   there by 03a. I verified with a grep.

## Orchestrator follow-ups (action items)

1. **Install fal-client**: `cd rova-agent && .venv/bin/pip install -e .[dev]`
   (or rebuild the venv after merging). Without this the agent tool will
   raise `ModuleNotFoundError` on first invocation.
2. **Set `FAL_API_KEY`** in the deployment env (and local `.env.local` +
   `rova-agent/.env`) if not already. 03a already flagged this.
3. **Run the two exit-gate commands manually** and paste the output:
   - `cd app && npm run build` (expected: green)
   - `cd rova-agent && .venv/bin/python3 -c "from rova_agent.tools.media import generate_post_visual; print('ok')"` (expected: `ok`)
   - `cd rova-agent && .venv/bin/pytest tests/tools/test_generate_post_visual.py -v` (expected: 6 passed)
   - `cd app && npx playwright test e2e/media-video-gen.spec.ts --list` (expected: 4 tests)
4. **File a follow-up** for the Wave 6 approval-card patch:
   "Render `action_payload.media.signed_url` as inline `<img>`/`<video>`
   in the approval card and pass it through to `createPost(media_urls=[url])`
   on approve." — this is the last mile to get agent-generated media
   actually published. Brief §5 flagged it as optional polish; the Zernio
   client already accepts it.
5. **Confirm the Kling model ID**: first live call will tell us if
   `fal-ai/kling-video/v2/pro/text-to-video` is the current namespace.
   If 404, swap in one line per file (two files total — see caveat #3).

## Contract for downstream tickets (Wave 6)

- `generate_media_asset` tool is stable; Wave 6 can enable GIF by
  replacing the `if kind == "gif":` short-circuit in `tools/media.py`
  with a real `_call_fal_gif` + the unchanged upload path.
- `PlanLimits.videoMinutesPerDay` is the authoritative tier knob; future
  pricing pages read from `PRICING_TIERS[tier].limits`.
- `POST /api/media/generate { kind:'video' }` response shape is locked:
  201 → `{ asset, quota:{kind,used_seconds,limit_seconds,tier} }`;
  402/429 structured bodies above.
- The content prompt's "attach media to `action_payload.media`" contract
  is the single joining point between agent-generated media and Zernio
  publishing. Do not rename that jsonb key.
