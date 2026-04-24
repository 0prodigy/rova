# ADR-011 — Media generation stack

**Status:** Proposed (awaiting T-W5-R1 research confirmation before Final).
**Date:** 2026-04-24.
**Owners:** Orchestrator.

## Context

Wave 5 requires on-demand image + GIF generation (T-W5-03a) and agent-auto-invoked image/gif/video generation (T-W5-03b). The user has asked us to evaluate:

- **Images:** fal.ai (Flux).
- **GIFs:** fal.ai-hosted gif/animation models.
- **Short video (3-10s):** LumaLabs Dream Machine, Runway Gen-3, Hugging Face Spaces, fal.ai (Kling, SVD, AnimateDiff).

Our constraints (from PRINCIPLES.md and the mission doc):

1. Freemium-first.
2. No new paid vendor without a written ADR (this doc).
3. Minimise vendor sprawl — prefer one SDK, one key, one billing line.
4. Per-user API key pattern already used for Zernio; can apply again if vendor supports it.
5. Generated assets must be commercially usable (user posts them publicly).

## Decision (pending research confirmation)

**Default: fal.ai single vendor across image, gif, video.** One SDK (`@fal-ai/client` TS, `fal-client` Python), one `FAL_API_KEY` env var (platform-wide key, not per-user — metering stays server-side via `usage_events` + `mediaPerDay` tier cap), one ADR.

Specific model choices (defaults — can be overridden via `model` parameter per call):
- **Image:** `fal-ai/flux/schnell` — fastest, cheapest, acceptable quality for social.
- **GIF:** `fal-ai/animatediff-v3` (or HotshotXL, whichever T-W5-R1 research confirms cheaper/faster in April 2026).
- **Video:** TBD — whichever of Kling / SVD / Luma-via-fal the research finds most cost-efficient for 3-10s clips.

## Rationale

1. **Single vendor** cuts operational complexity. One failure surface, one latency profile, one billing drift to watch.
2. **fal.ai** specifically because it hosts all three modalities behind one SDK. Replicate is a credible alternative but the SDK-single-vendor argument still routes us to fal (Replicate covers all three too, so research must tie-break on cost).
3. **Platform-wide key, not per-user.** Media generation is a fast-moving area where we want to aggregate spend + negotiate pricing; per-user keys would fragment that. We still meter per-user via `usage_events` + `mediaPerDay` tier caps, so abuse is bounded.
4. **Commercial license** — both fal.ai and Replicate pass through underlying model licenses; confirmed ADR Final only after research verifies specific models chosen are commercial-safe.

## Alternatives considered

### Alt A — Split vendors (image=fal, gif=fal, video=Luma)
Rejected unless T-W5-R1 finds fal.ai video quality/cost unacceptable. Adds an integration, a key, and a billing line for one capability.

### Alt B — Replicate for everything
Strong alternative. Will tie-break on cost envelope + SDK ergonomics in T-W5-R1 research. If Replicate wins, this ADR revision updates the "Decision" line; the rest of the design is vendor-agnostic (our `lib/media/fal.ts` becomes `lib/media/replicate.ts`).

### Alt C — Self-host (SDXL + AnimateDiff + SVD on Modal GPUs)
Rejected for v1. Freemium-first rule satisfied by fal's free credits; GPU hosting cost + maintenance is premature. Revisit at 10k users.

### Alt D — Defer video entirely
Acceptable fallback if T-W5-R1 finds no vendor with a viable freemium short-video tier. If chosen, T-W5-03b's video surface becomes "Coming soon" and the agent content node only auto-invokes image/gif. Not preferred — video is part of the v1 pitch in the landing revamp.

## Consequences

- **Dependency added:** `@fal-ai/client` (npm), `fal-client` (pypi). Both MIT-licensed per their repos.
- **Env var added:** `FAL_API_KEY`.
- **Bucket added:** Supabase Storage `rova-media` (private, signed URLs, 25MB cap).
- **New table:** `media_assets` (migration 021).
- **New enum value:** `usage_category.media_generation` (migration 021).
- **Tier limits extended:** `PlanLimits.mediaPerDay` (5/30/150 for launch/growth/scale).
- **Regression surface:** Zernio publish path now consumes an optional `media_urls[]` when an approval has media attached.
- **Abuse surface:** per-user daily cap in `quota.ts` + content-policy filters in prompt sanitizer.

## Status transition rules

- **Proposed → Final:** once T-W5-R1 research confirms fal.ai hits the cost envelope and names specific video model.
- **Final → Deprecated:** if we hit a scaling cliff or fal.ai becomes unreliable; requires follow-up ADR.

## Open questions

1. fal.ai rate-limiting behavior under burst (spike of 10+ agents auto-invoking simultaneously) — research item.
2. Video model commercial license — verify per model chosen.
3. Long-video roadmap (>10s) — out of scope for v1; noted for future.

## Related

- T-W5-R1 research — `agent-workspace/05-research/media-gen-freemium-2026.md` (pending).
- T-W5-03a implementation brief.
- T-W5-03b implementation brief.
- PRINCIPLES.md §2 (corner-cutting philosophy).
- PRINCIPLES.md §4 (OSS inspiration registry).
