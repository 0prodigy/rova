# ADR-029 — Image & video generation providers

**Status:** STUB.
**Owner:** rova-planner.
**Depends on research:** TBD scout brief — `agent-workspace/05-research/image-video-providers.md` (to be authored by rova-haiku-scout).

## Context
User mandate: "top class image/video generation", always with choice of **third-party API-key** OR **local-run** path. Core-path invariant: must work without any paid SaaS. Provider-agnostic interface required so users can swap providers without code changes.

## Candidate adapters
- **Third-party API-key (BYOK)**: fal.ai (Flux), Replicate, OpenAI Images, Ideogram, Runway, Luma, Pika. User supplies key.
- **Local-run**: ComfyUI (image, SDXL/Flux), AUTOMATIC1111, FFmpeg + Stable-Video-Diffusion, AnimateDiff. Runs on user hardware or an OPTIONAL self-hosted inference node.

## Options considered
1. **Provider interface + two adapter families (API-key + local).** Preferred.
2. **Single hardcoded provider.** Rejected — violates user mandate.
3. **Platform-key only.** Rejected — violates core-path invariant.

## Decision
TBD. Preferred: option 1 with ComfyUI as reference local adapter and fal.ai as reference API-key adapter.

## Consequences
TBD. Local-run adds a big-dependency optional install path; must be documented but never on core boot path.

## References
- To be created: scout research on current-state of OSS image/video generation stacks (Apr 2026).
