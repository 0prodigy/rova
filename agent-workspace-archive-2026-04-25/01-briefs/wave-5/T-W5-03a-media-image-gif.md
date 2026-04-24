# T-W5-03a — Media generation: image + GIF (on-demand)

## Model
Sonnet.

## Prereqs
- `T-W5-R1` research complete (`agent-workspace/05-research/media-gen-freemium-2026.md`).
- `agent-workspace/04-decisions/ADR-011-media-generation-stack.md` written (by orchestrator after reading R1).

## Why this ticket exists
Customers creating visual-post goals (IG, TikTok) expect to generate images and short GIFs from the compose screen and inside the agent's content node. Nothing exists today. This ticket ships the **on-demand** path (user clicks "Generate image / GIF" in `/dashboard/compose`). Agent auto-invocation is T-W5-03b.

## OSS inspiration
- `@fal-ai/client` TS SDK (default vendor pending ADR confirmation). No wrapper class — call the SDK in `app/src/lib/media/fal.ts` via thin typed functions.
- Supabase Storage "signed URLs" pattern from Supabase docs (exact pattern in `supabase/supabase` examples).

## Scope

### 1. Database migration `021_media_assets.sql`
Path: `infra/supabase/migrations/021_media_assets.sql`.

```sql
CREATE TYPE media_kind AS ENUM ('image', 'gif', 'video');
CREATE TYPE media_status AS ENUM ('pending', 'generating', 'ready', 'failed', 'deleted');

CREATE TABLE public.media_assets (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  kind           media_kind NOT NULL,
  status         media_status NOT NULL DEFAULT 'pending',
  prompt         text NOT NULL,
  model          text NOT NULL,              -- e.g. "fal-ai/flux/schnell"
  vendor         text NOT NULL,              -- "fal.ai"
  storage_path   text,                       -- Supabase storage path
  signed_url     text,                       -- last-issued signed URL (24h)
  signed_url_expires_at timestamptz,
  width          integer,
  height         integer,
  duration_ms    integer,                    -- for gif/video
  cost_usd       numeric(10,6),
  run_id         uuid REFERENCES public.agent_runs(id) ON DELETE SET NULL,
  approval_id    uuid REFERENCES public.approval_queue(id) ON DELETE SET NULL,
  error_message  text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX idx_media_assets_user_kind   ON public.media_assets(user_id, kind, created_at DESC);
CREATE INDEX idx_media_assets_run_id      ON public.media_assets(run_id);
CREATE INDEX idx_media_assets_status      ON public.media_assets(status);

ALTER TABLE public.media_assets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "media_assets_user_isolation"
  ON public.media_assets FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- Extend usage_events enum
ALTER TYPE usage_category ADD VALUE IF NOT EXISTS 'media_generation';
```

Also add a storage bucket via Supabase dashboard config (document in a comment at top of migration file):
```
-- Bucket: rova-media
-- Public: false (all reads via signed URL)
-- File size limit: 25 MB
-- MIME types: image/png, image/jpeg, image/webp, image/gif, video/mp4
```

Include ROLLBACK header.

### 2. Pricing.ts extension
Modify `app/src/lib/pricing.ts` `PlanLimits`:
```ts
export interface PlanLimits {
  accounts: number;
  aiPerMonth: number | null;
  activeGoals: number;
  actionsPerDay: number;
  mediaPerDay: number;        // NEW — image+gif+video combined
}
```
Values:
- Launch: 5
- Growth: 30
- Scale: 150

Update all three tier objects (lines 77, 110, 141). Add a line to their `features` arrays.

Add helper `mediaUsedToday(userId)` in new file `app/src/lib/media/quota.ts`:
```ts
export async function mediaUsedToday(userId: string): Promise<number>
```
Queries `SELECT count(*) FROM media_assets WHERE user_id=$1 AND created_at >= date_trunc('day', now()) AND status IN ('ready','generating')`.

### 3. Core library — `app/src/lib/media/fal.ts`
Thin wrapper using `@fal-ai/client` (add to dependencies: `npm i @fal-ai/client` in the app dir; cite version in log).

Functions:
```ts
export interface GenerateImageOptions {
  prompt: string;
  aspect_ratio?: "1:1" | "16:9" | "9:16" | "4:5";
  model?: "fal-ai/flux/schnell" | "fal-ai/flux/dev";  // default schnell
}

export interface GenerateGifOptions {
  prompt: string;
  duration_s?: number;        // 2-4s default 3
  model?: "fal-ai/animatediff-v3" | "fal-ai/hotshotxl";
}

export async function generateImage(opts: GenerateImageOptions): Promise<{ url: string; cost_usd: number; width: number; height: number; model: string; }>;
export async function generateGif(opts: GenerateGifOptions): Promise<{ url: string; cost_usd: number; width: number; height: number; duration_ms: number; model: string; }>;
```

Contract:
- Reads `FAL_API_KEY` from env.
- Retries on 429/5xx up to 3 times with exp backoff.
- Throws typed `MediaGenerationError` on failure.
- Returns a temporary CDN URL (fal.ai-hosted); caller is responsible for downloading + uploading to Supabase Storage.

### 4. Storage helper — `app/src/lib/media/storage.ts`
```ts
export async function downloadAndStore(opts: {
  userId: string;
  assetId: string;
  sourceUrl: string;
  mimeType: string;
}): Promise<{ storage_path: string; signed_url: string; signed_url_expires_at: Date }>;
```
- Streams `sourceUrl` → Supabase storage bucket `rova-media` under `{userId}/{assetId}.{ext}`.
- Creates 24h signed URL.
- On failure: throws; caller writes `status='failed'` + `error_message`.

### 5. API routes

`POST /api/media/generate`
- Body: `{ kind: "image" | "gif", prompt: string, aspect_ratio?, duration_s? }`.
- Auth: `getUserId`.
- Check `mediaUsedToday(userId) < tier.mediaPerDay`. On cap: 429 with `{error: "Daily limit reached", upgrade_url: "/dashboard/pricing"}`.
- Insert `media_assets` row status=`pending`.
- Call `generateImage` or `generateGif` → `downloadAndStore` → UPDATE row status=`ready` + paths + cost.
- Log `usage_events` row `category='media_generation', units=1, cost_usd, meta={kind, model}`.
- Emit Langfuse trace `media.generate` with kind + model + latency_ms.
- Return `{ asset: {id, signed_url, kind, cost_usd, width, height} }`.

`GET /api/media/assets`
- Query: `kind?`, `limit?=20`, `cursor?` (asset id).
- Returns user's media assets, newest first. RLS via service client + `user_id` filter.
- If a signed URL expired (compare `signed_url_expires_at`), re-sign before returning.

`DELETE /api/media/assets/[id]`
- Marks status=`deleted`. Attempts storage cleanup (best-effort; log on failure).

### 6. Compose UI integration
File: `app/src/app/dashboard/compose/page.tsx` (exists).

Add a new section "Visual" above or beside the post textarea:
- Tabs: "Image" | "GIF".
- Prompt input (defaults to the post text; user can edit).
- Aspect-ratio chips for image.
- "Generate" button → calls `/api/media/generate` with a loading spinner (typical latency 5-15s).
- Result preview; "Attach to post" button which writes the URL into post draft payload (existing post-creation flow already supports `media_urls[]` — verify; if not, add `media_urls: string[]` field to the draft state locally and mark Zernio publish path as "next ticket wires this").
- "Regenerate" + "Discard" actions.
- Gallery tab "My library" → `GET /api/media/assets` grid.

If the user is at the `mediaPerDay` cap, the Generate button is disabled with a tooltip "Daily limit reached — upgrade to generate more" linking to pricing.

### 7. No dead buttons
- If `FAL_API_KEY` is missing from env (dev-only scenario), the Generate section renders with a banner "Media generation isn't configured on this deployment — contact your admin" and buttons disabled.
- If user tier `mediaPerDay === 0` (shouldn't happen with current tiers but defensive), same treatment.

## Files to create / modify

| Action | Path |
|--------|------|
| NEW | `infra/supabase/migrations/021_media_assets.sql` |
| NEW | `app/src/lib/media/fal.ts` |
| NEW | `app/src/lib/media/storage.ts` |
| NEW | `app/src/lib/media/quota.ts` |
| NEW | `app/src/lib/media/types.ts` |
| NEW | `app/src/app/api/media/generate/route.ts` |
| NEW | `app/src/app/api/media/assets/route.ts` |
| NEW | `app/src/app/api/media/assets/[id]/route.ts` |
| MOD | `app/src/app/dashboard/compose/page.tsx` — add Visual section |
| NEW | `app/src/app/dashboard/compose/media-panel.tsx` |
| NEW | `app/src/app/dashboard/compose/media-library-grid.tsx` |
| MOD | `app/src/lib/pricing.ts` — add `mediaPerDay` to PlanLimits + all three tiers |
| NEW | `app/tests/e2e/media-generation.spec.ts` |
| MOD | `app/package.json` — add `@fal-ai/client` |
| MOD | `app/.env.example` — add `FAL_API_KEY=` |

## Out of scope
- Video (T-W5-03b).
- Agent auto-invocation (T-W5-03b).
- Image editing / inpainting.
- Upscaling.
- User-uploaded image variation.
- Avatar / TTS / face gen.

## Observability
- Every generate call → Langfuse span `media.generate` with model, kind, latency, cost.
- `usage_events` row per generation.
- OTel span around `/api/media/generate` with attributes.

## Guardrails
- Prompt sanitization: strip obvious injection markers (`\n\nSystem:`, etc.) — reuse existing helper if present, else inline 10-LOC regex.
- Prompt length cap 500 chars.
- Reject `aspect_ratio` not in enum.
- Tier cap enforced server-side (not just in UI).
- If fal.ai reports content-policy block, status=`failed`, error_message=`"Content policy: <reason>"`, surfaced in UI with retry.

## E2E test path (required)
`app/tests/e2e/media-generation.spec.ts`:
1. Sign in.
2. Nav `/dashboard/compose`.
3. Open Visual → Image tab.
4. Enter prompt "test sunset sky, no text".
5. Mock `POST /api/media/generate` with Playwright route to return a fixture (real API out of scope for CI). Fixture matches real response shape.
6. Assert preview image renders.
7. Click "Attach to post" → assert the post draft body state contains the signed URL.
8. Query DB: assert one row in `media_assets` with `status='ready'` for test user.
9. Query DB: assert one row in `usage_events` with `category='media_generation'`.

Additionally, one **non-CI integration test** (`app/tests/integration/media-generation.int.spec.ts`) that hits real fal.ai with `FAL_API_KEY` from env, skipped unless env var `INTEGRATION_TESTS=1`. Documented in test file header.

## Definition of done
- [ ] Migration applies clean.
- [ ] `mediaPerDay` added to PlanLimits for all three tiers.
- [ ] `/api/media/generate` produces a real image (manual test).
- [ ] Compose UI can generate, preview, attach, and discard.
- [ ] Tier cap enforced — N+1st call returns 429.
- [ ] Playwright spec green.
- [ ] Langfuse span + `usage_events` row verified for a real call.
- [ ] `02-outputs/T-W5-03a/log.md` written.

## Progress log
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/T-W5-03a/log.md`
