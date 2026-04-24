# T-W5-03b — Short video + agent auto-invocation content node

## Model
Sonnet. High thinking on the agent-node integration; standard on the video SDK plumbing.

## Prereqs
- **T-W5-03a** fully merged — this ticket reuses `media_assets` table, `/api/media/generate` endpoint, `mediaPerDay` quota, `lib/media/fal.ts` file.
- **T-W5-01** merged — this ticket consumes `state.params.quiz_answers.needs_visuals`.
- **ADR-011** written — specifies video vendor (fal.ai default; alt vendor if research says so).

## Why this ticket exists
Image + GIF ship in 03a via user click. Two things still missing:
1. **Short video generation** (3-10s) — for reel/story content.
2. **Agent auto-invocation** — when a goal's `quiz_answers.needs_visuals` is `"image" | "gif" | "video" | "mixed"`, the agent's content-production node must generate + attach the asset automatically instead of the user doing it manually.

## OSS inspiration
- `@fal-ai/client` SDK — reuse from 03a.
- Agent-framework pattern: look at the existing `tools/drafting.py` + `tools/queue.py` — the new tool mirrors their shape.
- LangChain `tools/multimodal` examples for pattern of "agent produces structured draft with media slot".

## Scope

### 1. Video generation in `app/src/lib/media/fal.ts`
Add to the existing file from 03a:
```ts
export interface GenerateVideoOptions {
  prompt: string;
  duration_s?: number;       // 3-10s; default 5
  aspect_ratio?: "9:16" | "16:9" | "1:1";
  model?: string;            // ADR-specified default
}
export async function generateVideo(opts: GenerateVideoOptions): Promise<{ url: string; cost_usd: number; width: number; height: number; duration_ms: number; model: string; }>;
```

Characteristics:
- Video gen is slow (30-120s). Call fal.ai with a job-polling pattern — the SDK supports async submission + poll, use that.
- If the poll exceeds 180s, throw `MediaGenerationError("timeout")`.

### 2. Extend `POST /api/media/generate` from 03a
Accept `kind: "video"` in addition to image/gif. Route through `generateVideo`. All quota/usage/storage logic reuses 03a's pipeline.

**Latency handling:** since video can take 2min, the route should either:
- (Option A, chosen) Run synchronously but with `export const maxDuration = 180` on the Next.js route. Acceptable because agent path uses the Python tool, not this route.
- (Option B, rejected) Fire-and-forget with SSE — unnecessary complexity for v1.

Document the choice in-file.

### 3. Python agent tool — `generate_media_asset`
New file: `rova-agent/src/rova_agent/tools/media.py`.

```python
async def generate_media_asset(
    *,
    user_id: UUID,
    run_id: UUID,
    kind: Literal["image", "gif", "video"],
    prompt: str,
    aspect_ratio: str = "1:1",
    duration_s: int | None = None,
) -> MediaAssetResult:
    """
    Calls fal.ai directly via Python (fal-client pypi). Uploads result to
    Supabase Storage under rova-media bucket. Inserts media_assets row
    with run_id set. Returns {asset_id, signed_url, kind, cost_usd}.

    Enforces per-user daily quota via a SELECT count(*) check. On cap: returns
    {status: 'quota_exceeded'} — calling node must fall back gracefully
    (post without media).

    Logs usage_events + emits Langfuse span, mirroring the Next.js route
    pattern from 03a.
    """
```

- Add `fal-client` to `rova-agent/pyproject.toml`.
- Reuse `rova_agent/config.py` for `FAL_API_KEY`.
- Storage upload: use `supabase-py` if available in rova-agent, else use the signed-upload-URL REST pattern. Check `rova-agent/src/rova_agent/tools/common.py` for the existing Supabase client helper first.
- Register the tool in `rova_agent/tools/__init__.py` and in the planner's tool manifest (`prompts/registry.py` or equivalent — grep for how `queue_for_approval` is registered and follow suit).

### 4. Agent content-node wiring

**Do not** add new branches or node IDs to `generic_goal.py`. The engine is intentionally LLM-driven.

Instead, update the content-generation prompt in `rova-agent/src/rova_agent/prompts/goals/content_act.md` (or wherever `_build_content_act_prompt` reads from — grep `_build_content_act_prompt` in `generic_goal.py`; check `prompts/library/` directory):
- Add a section describing the `generate_media_asset` tool.
- Add instruction: "If `quiz_answers.needs_visuals` is 'image', 'gif', 'video', or 'mixed', before enqueueing each post for approval, call `generate_media_asset` with `kind` matching the need. Attach the returned `signed_url` + `asset_id` to the draft's `action_payload.media` field. If the tool returns `quota_exceeded`, post text-only and record a note in `reasoning`."

Update the approval row shape contract — `approval_queue.action_payload.media` becomes a known field:
```json
{
  "media": {
    "asset_id": "uuid",
    "kind": "image" | "gif" | "video",
    "signed_url": "...",
    "alt_text": "..."
  }
}
```
The Zernio publish path must attach this media when present. Modify `rova-agent/src/rova_agent/adapters/` (grep for the Zernio publish helper used on approval; if Instagram, it lives in the IG adapter per Wave 1). Wire media through to Zernio's `createPost({content, platforms, options: {media_urls: [...]}})` — verify the Zernio API signature via `tmp/zernio-node/` if unclear.

### 5. Approval UI — render media
File: the approval card component (grep `approval_queue` in `app/src/app/dashboard/approvals/` — should exist from Wave 3).
- When `action_payload.media` present, render inline preview.
- Image: `<img>` with `signed_url`.
- GIF: same (browsers treat as image).
- Video: `<video controls muted loop>`.
- Approver can click "Regenerate media" which calls a new `POST /api/media/regenerate` that inserts a new `media_assets` row tied to the same `approval_id`, replaces the media on the approval row, preserves the draft text. This path is optional polish — if time constrained, ship without and document in follow-up.

### 6. No dead buttons
- If `quiz_answers.needs_visuals === "video"` but tier quota is insufficient for video generation cost (fal.ai video is costly), the prompt's fallback branch is invoked — agent posts text-only with a note. The user sees a note in the approval card: "Video generation skipped (daily cap reached)."

## Files to create / modify

| Action | Path |
|--------|------|
| MOD | `app/src/lib/media/fal.ts` (from 03a) — add `generateVideo` |
| MOD | `app/src/lib/media/types.ts` — add video fields |
| MOD | `app/src/app/api/media/generate/route.ts` — accept `kind: "video"` |
| NEW | `rova-agent/src/rova_agent/tools/media.py` |
| MOD | `rova-agent/src/rova_agent/tools/__init__.py` |
| MOD | `rova-agent/pyproject.toml` — add `fal-client` |
| MOD | `rova-agent/src/rova_agent/prompts/goals/*.md` (content/act prompt) — add tool instruction |
| MOD | `rova-agent/src/rova_agent/prompts/registry.py` — register new tool |
| MOD | Zernio publish path (adapter) — consume `action_payload.media` |
| MOD | Approval UI card — render media preview |
| NEW | `app/src/app/api/media/regenerate/route.ts` (optional polish) |
| NEW | `rova-agent/tests/tools/test_generate_media_asset.py` |
| NEW | `app/tests/integration/agent-media-attach.int.spec.ts` — gated by INTEGRATION_TESTS=1 |

## Out of scope
- Media editing post-generation.
- Multi-clip videos / transitions.
- Subtitles / audio generation.
- Retroactively adding media to an existing approval that didn't request it.
- Image → video (img2vid) unless ADR-011 picks it as the default video flow.

## Observability
- Langfuse span `tool.generate_media_asset` with kind, model, latency, cost.
- `agent_observations` row: `action={type: 'generate_media', kind, prompt}`, `outcome={asset_id, cost_usd}` or `{status: 'quota_exceeded'}`.
- `usage_events` row per successful gen.
- OTel span in the Python tool.

## Guardrails
- Same prompt sanitization as 03a.
- Video prompts forbidden to contain identifiable real-person names (cap in prompt template + server-side string check against a small blocklist file).
- Auto-invocation is only triggered when `quiz_answers.needs_visuals` is one of the four values, not on every post.
- If the content prompt attempts to call `generate_media_asset` without a valid `kind`, the tool raises a typed validation error — caught, `status='failed'`, fallback to text-only.

## Migration
No new migration. `media_assets` (from 021) + `usage_events.media_generation` (enum value added in 021) already exist.

## E2E test path (required)

### Python — `rova-agent/tests/tools/test_generate_media_asset.py`
- Mock fal-client. Assert tool inserts `media_assets` row, returns expected shape.
- Assert quota path: when `mediaUsedToday(user) >= limit`, returns `{status: 'quota_exceeded'}` without calling fal.ai.

### Integration — `app/tests/integration/agent-media-attach.int.spec.ts`
Gated by `INTEGRATION_TESTS=1`. Uses a test Supabase + real fal.ai:
1. Seed a test user with tier `growth` (mediaPerDay=30).
2. Seed a `goals` row with `config.quiz_answers.needs_visuals = "image"`.
3. Start an agent run via HMAC-signed call.
4. Poll agent run until first approval row lands.
5. Assert the approval row has `action_payload.media.asset_id` set.
6. Assert the linked `media_assets` row exists with `status='ready'`, `signed_url` valid.

Not in CI; documented in test header as "run manually before PR merge."

## Definition of done
- [ ] `generateVideo` works against fal.ai (manual test).
- [ ] `generate_media_asset` Python tool works (pytest green).
- [ ] Content-act prompt updated, new tool registered; planner can invoke it.
- [ ] Agent run with `needs_visuals="image"` produces approval rows with media attached (integration test green, or manual demo recorded).
- [ ] Zernio publish path carries media through to platform.
- [ ] Approval UI renders image/gif/video previews.
- [ ] Quota exceeded falls back to text-only with visible note.
- [ ] Langfuse + usage_events verified for a real agent-triggered generation.
- [ ] `02-outputs/T-W5-03b/log.md` written.

## Progress log
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/T-W5-03b/log.md`
