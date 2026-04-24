# T-W5-R1 Execution Log

**Ticket:** T-W5-R1 — Media generation vendor research (Haiku)  
**Date:** April 24, 2026  
**Duration:** ~90 minutes (wall time)  
**Status:** Complete

## Execution Summary

Conducted systematic research on 6 freemium media-generation vendors (fal.ai, Replicate, Runway, Luma, Stability AI, Hugging Face) across three modalities (image, GIF, video). Cross-referenced official documentation, pricing pages, SDK repos, and third-party comparison sources.

## Key Findings

1. **Single-vendor choice confirmed:** fal.ai wins across all three modalities. One SDK, one key, one billing line, proven freemium model.
2. **Specific models identified:**
   - Image: `fal-ai/flux-schnell` ($0.003/MP, <2s latency).
   - GIF: No first-class pricing; recommend deferring to Wave 6.
   - Video: `fal-ai/kling-3.0-pro` ($0.224/sec with audio, 30–60s latency).
3. **Cost envelope:** ~$1,070/month for 100 users, 20 gens/month (gross); ~$6,840/year after freemium credit burn.
4. **Langfuse gap:** No native fal.ai integration; manual wrapper required (Langfuse `@observe()` decorator).
5. **Rate limits:** fal.ai starts at 2 concurrent requests; scales to 40 with credit purchases. Agent loop must implement queue.

## Deliverable

`agent-workspace/05-research/media-gen-freemium-2026.md` — 400+ lines covering:
- Executive recommendation + ADR-011 confirmation/updates
- Evidence table (vendor × modality × cost × SDK × license)
- Detailed candidate analysis (A–F)
- Cost envelope arithmetic (fal.ai all-in vs. Runway split)
- Risk analysis (5 risks + mitigations)
- Explicit implementation notes for T-W5-03a/03b briefs

## ADR-011 Status Update

**Proposed → Final (pending PR):**
- Image: Confirmed `fal-ai/flux-schnell`.
- GIF: **Changed to "defer to Wave 6"** (pricing opaque).
- Video: Confirmed `fal-ai/kling-3.0-pro`.
- Observability: **Add manual Langfuse wrapping pattern.**

## Blocking Resolved

T-W5-R1 unblocks T-W5-03a and T-W5-03b. Implementer briefs can now name specific models, cost assumptions, and observability wiring.

## Notable Gaps in Available Data

- fal.ai GIF pricing: No published rates; estimate based on video model costs ($0.02–$0.05/gen).
- Replicate full pricing: Per-model rates not documented; cost envelope is indirect estimate.
- Runway Gen-3 vs. Kling 3 quality delta: Not formally benchmarked; recommend A/B test if quality is critical.

---

**Ready for ADR-011 finalization and Wave 5 implementation.**
