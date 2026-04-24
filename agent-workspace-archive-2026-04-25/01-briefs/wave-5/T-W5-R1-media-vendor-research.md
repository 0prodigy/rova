# T-W5-R1 — Media generation vendor research (Haiku)

## Model
Haiku. Pure research, no code.

## Purpose
Block for T-W5-03a and T-W5-03b. Confirm the fal.ai-first assumption or provide a specific vendor split. No guessing current pricing.

## Deliverable
`agent-workspace/05-research/media-gen-freemium-2026.md` (new file) containing:

1. **Image generation.** For each candidate (fal.ai Flux, Replicate, Stability AI direct, HF Inference), list as of April 2026:
   - Free-tier ceiling (requests/month or credit dollars)
   - Typical cost per 1024×1024 image at SDXL-ish quality
   - API latency p50
   - License on generated images (commercial use?)
   - Node SDK name + typed output shape

2. **GIF / short-loop animation.** Candidates: fal.ai AnimateDiff / HotshotXL, Runway Gen-3 Alpha Turbo, Replicate AnimateDiff. Same fields.

3. **Short video (3-10s).** Candidates: fal.ai Kling/SVD, Luma Dream Machine, Runway Gen-3, fal.ai "AnimateDiff motion". Same fields plus: max duration, resolution cap.

4. **Recommendation.** One of:
   - (a) fal.ai for all three — justify with cost + single-SDK ergonomics.
   - (b) Split — name which vendors for which media type and why.
   - (c) Defer video — if no vendor has a usable free tier for v1, document and recommend "Coming soon" treatment, specify what that UX looks like.

5. **Cost envelope.** Assuming 100 active users × 20 media gens/month (rough v1 estimate), monthly cost per option. Cite the math.

6. **Authentication model.** Per-user API key (LateWiz pattern, like Zernio) or single platform key with per-user metering? Explicit recommendation with tradeoffs.

## Out of scope
- Avatars (F-06) — deferred per mission doc.
- Long-form video — not v1.
- Actually signing up for any vendor. Read docs only.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/00-mission.md` — vendor philosophy, freemium-first rule.
- `/Users/prodigy/prodigy/social-agent/PRINCIPLES.md` §4 — OSS inspiration registry.

## Success criteria
- Every number has a source URL (fal.ai docs, Replicate pricing page, etc.), timestamped.
- Clear go/no-go on each candidate — no "it depends."
- Cost envelope section has real arithmetic, not hand-waving.
- The downstream ADR author can write `ADR-011` without further research.

## Budget
4 hours.

## Progress log
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/T-W5-R1/log.md`
