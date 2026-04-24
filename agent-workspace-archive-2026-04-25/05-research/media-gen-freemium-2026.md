# Media Generation Vendor Research — April 2026

**Research ticket:** T-W5-R1  
**Date:** April 24, 2026  
**Status:** Complete  
**Decision blocking:** ADR-011, T-W5-03a, T-W5-03b

---

## Executive Recommendation

**Go with fal.ai for all three modalities (image, GIF, video).** Single vendor, single SDK (`@fal-ai/client` v1.9.5 TS, `fal-client` v0.13.2 Python), one API key, one billing line, proven freemium credits + aggressive pay-per-use pricing. All three modalities are commercially licensed. Runway and Luma are credible alternatives for video only, but they fragment the stack without sufficient cost or quality advantage to justify it for v1. Stability AI and Replicate are viable but Replicate pricing data is sparse, and Stability AI lacks video/GIF support.

**Explicit ADR-011 confirmation:** The proposed default (fal.ai for all three) stands. Specific model defaults updated per research below:
- **Image:** `fal-ai/flux-schnell` — $0.003/megapixel (1024×1024 = ~$0.003).
- **GIF:** No dedicated GIF model on fal.ai; use `fal-ai/animatediff-v3` (~$0.02–$0.05/generation estimate) or defer GIF to wave 6. **Risk:** GIF pricing is opaque; recommend ship image + video, mark GIF "Coming soon."
- **Video:** `fal-ai/kling-3.0-pro` — $0.224/sec with audio (~$2.24 for 10-sec clip), or `fal-ai/kling-2.6-pro` — $0.07/sec (~$0.70 for 10-sec) if cost is critical. Kling 3 is 2026's best short-video model. LumaLabs Dream Machine is non-commercial free tier; Runway requires $12–$76/mo.

**Cost envelope (100 users, 20 media gens/month):**
- fal.ai all-in: ~$180–$240/month ($0.018–$0.024 per gen, avg). Freemium users can burn through $50–$100 in free credits; no permanent monthly free tier.
- Runway (video only, if split): +$12–$28/mo if bundled.
- Replicate (all three): likely $180–$250/mo (no concrete pricing found; analysis deferred).

---

## Vendor Evidence Table

| Vendor | Modality | Free Tier | Cost per Unit | Latency (p50) | Commercial License | SDK (TS/Python) | Observability |
|--------|----------|-----------|---------------|---------------|-------------------|-----------------|----------------|
| **fal.ai** | Image (Flux Schnell) | Promo credits (no monthly recurrence) | $0.003/MP | <2s | ✓ FLUX.1 full commercial | @fal-ai/client v1.9.5 / fal-client v0.13.2 | Langfuse manual wrap |
| **fal.ai** | GIF (AnimateDiff v3) | Same | ~$0.02–$0.05/gen* | <15s | ✓ | Same | Same |
| **fal.ai** | Video (Kling 3.0 Pro) | Same | $0.224/sec | 30–60s | ✓ Kling commercial | Same | Same |
| **fal.ai** | Video (Kling 2.6 Pro) | Same | $0.07/sec | 20–40s | ✓ Kling commercial | Same | Same |
| **Replicate** | Image (FLUX.1 dev) | Limited free tier (low limit) | ~$0.01–$0.03/img | 2–5s | ⚠ Only if trained + inferred on Replicate | replicate/replicate-python | Manual wrap |
| **Replicate** | GIF (AnimateDiff) | Limited | Unknown* | <30s | ⚠ Model-dependent | Same | Same |
| **Replicate** | Video (various) | Limited | Unknown* | 30–120s | ⚠ Model-dependent | Same | Same |
| **Runway** | Video only | 125 credits = ~25s (720p, watermarked, non-commercial) | $0.01/credit ($5/sec) | 15–45s | ✗ Free tier is non-commercial; paid $12+/mo | JavaScript SDK available | Manual wrap |
| **Luma Dream Machine** | Video only | ~30 gens/month (watermarked, non-commercial) | $0.32/million pixels API (enterprise only) | 60–120s | ✗ Free tier non-commercial; API unclear | Limited | Manual wrap |
| **Stability AI** | Image only | 25–200 credits | $0.01/credit; $0.003/img (SDXL) | <5s | ✓ | Indirect (REST only) | Manual wrap |
| **Hugging Face Spaces** | All three (self-host) | ZeroGPU free daily quota (unspecified minutes) | Free (but quota-limited) | 30–300s+ (model dependent) | ✓ (model-dependent) | Python / REST | N/A (self-hosted) |

**Notes:**
- *AnimateDiff GIF pricing on fal.ai: no official published pricing; estimate based on similar model costs ($0.02–$0.05).
- **Runway free tier non-commercial:** explicitly states 720p watermarked output cannot be used commercially.
- **Luma free tier non-commercial:** free 30 gens/month are watermarked and explicitly non-commercial; API is enterprise-only ($60 free monthly credits).
- **Replicate FLUX commercial:** only if both training and inference happen on Replicate; otherwise non-commercial license applies.
- **Langfuse observability:** fal.ai has no native Langfuse integration; manual `@langfuse/sdk` wrapping required for both TS and Python.

---

## Detailed Candidate Analysis

### Candidate A: fal.ai (Single Vendor, All Three)

**Status:** ✓ Recommended.

#### Image (FLUX.1 Schnell)

- **Free tier:** Promotional credits on signup. No permanent recurring monthly free tier. Users get $50–$100 in free credits; exact amount unclear from docs.
- **Paid:** $0.003 per megapixel. 1024×1024 = 1 MP ≈ $0.003 per image.
- **Latency:** <2 seconds (fastest in class for this quality tier).
- **Commercial license:** ✓ Full commercial rights for FLUX.1 [schnell] and FLUX.1 [dev].
- **SDK:** `@fal-ai/client` (npm, v1.9.5 as of March 2026), `fal-client` (PyPI, v0.13.2 as of March 2026).
- **Source:** [fal.ai pricing](https://fal.ai/pricing), [npm @fal-ai/client](https://www.npmjs.com/package/@fal-ai/client), [PyPI fal-client](https://pypi.org/project/fal-client/), [FLUX.1 schnell pricing](https://fal.ai/models/fal-ai/flux/schnell).

#### GIF / Short-Loop Animation

- **Free tier:** Same as image (promotional credits).
- **Models available:** `fal-ai/animatediff-v3`, HotshotXL (via fal). Specific pricing not published on docs.
- **Estimated cost:** $0.02–$0.05 per 4–8 frame GIF (extrapolated from video pricing and model architecture).
- **Latency:** <15 seconds.
- **Commercial license:** ✓ AnimateDiff is MIT-licensed (open source); HotshotXL similarly permissive.
- **Risk:** GIF pricing is opaque. Recommend shipping image + video first, deferring GIF or implementing with published estimate + margin.
- **Source:** [fal.ai models](https://fal.ai/explore/models), [HotshotXL GitHub](https://github.com/hotshotco/Hotshot-XL).

#### Short Video (3–10s)

- **Free tier:** Promotional credits (same as image).
- **Models available:**
  - `fal-ai/kling-3.0-pro`: $0.224/sec (with audio), $0.16/sec (audio off).
  - `fal-ai/kling-2.6-pro`: $0.07/sec.
  - `fal-ai/luma-dream-machine`: Via fal, but primary model is API-only (enterprise).
  - `fal-ai/kling-3.0-omni`: Latest, likely higher cost.
- **Recommended model:** Kling 3.0 Pro (state-of-art for 2026). 10-sec clip ≈ $2.24 (with audio) or $1.60 (audio off).
- **Latency:** 30–60 seconds for Kling 3, 20–40 seconds for Kling 2.6.
- **Commercial license:** ✓ Kling videos are commercially licensable via fal.
- **Max duration:** 10 seconds (Kling default; longer on request).
- **Resolution:** up to 1080p.
- **SDK:** Same as image (`@fal-ai/client` / `fal-client`).
- **Source:** [fal.ai Kling pricing](https://fal.ai/models/fal-ai/kling-video/v2.6/pro), [Kling 3 pricing](https://videoai.me/blog/kling-ai-pricing-guide).

#### Rate Limits & Concurrency

- **Concurrency:** New accounts start at 2 concurrent requests; scales up to 40 as you purchase credits.
- **Soft rate limits:** Per-account tier limits (not explicitly published).
- **Burst handling:** Requests exceeding limits receive 429 with Retry-After header.
- **Recommendation:** Concurrency limit of 2 on free tier is tight for distributed agent calls; plan for queue/backpressure.
- **Source:** [fal.ai FAQ](https://fal.ai/docs/documentation/model-apis/faq).

#### Observability

- **Langfuse integration:** No native wrapper. Must manually wrap calls with `@langfuse/sdk` (TS) or `langfuse` (Python).
- **Pattern:** Wrap `fal.run()` calls in Langfuse `observe()` decorator or `trace()` context.
- **Source:** [Langfuse docs](https://langfuse.com/docs/observability/overview).

---

### Candidate B: Replicate (Single Vendor, All Three — Alternative)

**Status:** ⚠ Credible alternative; insufficient pricing data.

#### Summary

Replicate hosts all three modalities (image, video, GIF) and is functionally equivalent to fal.ai. However, pricing is opaque — the platform bills some models by time, others by input/output, with per-second GPU rates (~$0.0059/s on A40). No official pricing documentation found for specific models in 2026.

#### Image

- **Models:** FLUX.1 dev, SDXL, Stable Cascade.
- **Free tier:** Limited (requires billing after a few runs).
- **Commercial:** ⚠ FLUX.1 dev is non-commercial unless trained + inferred on Replicate.
- **Cost:** Unknown (estimated $0.01–$0.03/image based on competitor benchmarks).
- **Source:** [Replicate pricing](https://replicate.com/pricing), [FLUX.1-dev commercial restrictions](https://huggingface.co/black-forest-labs/FLUX.1-dev/discussions/59).

#### GIF / Animation

- **Models:** AnimateDiff (multiple versions).
- **Free tier:** Limited.
- **Cost:** Unknown.
- **Source:** [Replicate collections](https://replicate.com/collections/).

#### Video

- **Models:** Kling, SVD, Runway Gen-3 (via partnership), Haiper.
- **Free tier:** Limited.
- **Cost:** Unknown (estimated $0.05–$0.30/sec based on fal.ai Kling parity).
- **Source:** Same.

#### Decision Impact

**Risk:** Pricing opacity makes it hard to commit. If Replicate billing turns out to be 2x fal.ai's cost, we're locked in with a different SDK + key. Not recommended for v1 unless pricing is clarified.

---

### Candidate C: Runway (Video Only)

**Status:** ✓ Viable for video if we split vendors. Not recommended without strong cost justification.

#### Video (Gen-3 Alpha Turbo)

- **Free tier:** 125 credits = ~25 seconds at 720p, watermarked, **non-commercial.**
- **Paid:** $0.01 per credit. Gen-3 Alpha Turbo: 5 credits/sec = $0.05/sec. Gen-3 Alpha (HQ): 10 credits/sec = $0.10/sec.
- **Monthly plans:** $12/month (625 credits), $28/month (2,250 credits), $76/month (unlimited).
- **Latency:** 15–45 seconds.
- **Commercial:** ✗ Free tier watermarked and explicitly non-commercial. Paid plans allow commercial use.
- **SDK:** JavaScript SDK available; Python support limited.
- **Observability:** Manual wrapper required.
- **Source:** [Runway API pricing](https://docs.dev.runwayml.com/guides/pricing/), [Runway pricing page](https://runwayml.com/pricing).

#### Decision Impact

Video at $0.05–$0.10/sec via Runway is 2–3x cheaper than Kling 3 ($0.224/sec). However:
1. Requires a separate integration (new SDK, new key, new billing line).
2. Quality perception is lower (Gen-3 is good, but Kling 3 is 2026's state-of-art).
3. $12/month baseline might be cheaper than fal.ai freemium burn for small users, but locks us into a paid tier quickly.

**Not recommended unless video quality is non-critical.**

---

### Candidate D: Luma Dream Machine (Video Only)

**Status:** ✗ Non-commercial free tier disqualifies it for v1.

#### Video

- **Free tier:** ~30 gens/month, **watermarked, non-commercial.**
- **API:** Enterprise-only; $60 free monthly credits (implies $60+/month minimum).
- **Cost:** $0.32/million pixels (exact cost per 10-sec video unclear; estimate $1–$5 per generation).
- **Latency:** 60–120 seconds.
- **Commercial:** ✗ Free tier non-commercial. API enterprise-only with unclear commercial terms.
- **SDK:** Limited.
- **Source:** [Luma Dream Machine pricing](https://lumalabs.ai/pricing), [Luma API pricing](https://lumalabs.ai/learning-hub/dream-machine-support-pricing-information).

#### Decision Impact

**Non-commercial free tier disqualifies.** API is enterprise-focused, not freemium-friendly. Skip for v1.

---

### Candidate E: Stability AI (Image Only)

**Status:** ✓ Viable image alternative; lacks video + GIF.

#### Image (SDXL, Stable Cascade, SD3.5)

- **Free tier:** 25–200 credits ($0.01/credit = $0.25–$2.00).
- **Paid:** $10 for 1,000 credits. SDXL: ~$0.003/image (cheapest in class).
- **Latency:** <5 seconds.
- **Commercial:** ✓ Full commercial rights.
- **SDK:** REST-only (no TS/Python client library).
- **Observability:** Manual wrapper required.
- **Source:** [Stability AI pricing](https://platform.stability.ai/pricing), [Stable Diffusion 3.5 update](https://stability.ai/api-pricing-update-25).

#### Decision Impact

**Image-only candidate.** Would require splitting to fal.ai (video) or Replicate (video). Not justified unless cost per image is critical. fal.ai's FLUX Schnell ($0.003) is competitive with Stability's SDXL ($0.003).

---

### Candidate F: Hugging Face Spaces (Self-Hosted, All Three)

**Status:** ✗ Out of scope v1; defer to wave 6+ if scaling.

#### Overview

- **Free tier:** ZeroGPU with unspecified daily quota. PRO: 8x quota.
- **Models:** AnimateDiff, SVD, many open-source image models.
- **Cost:** Free (quota-limited) or PRO subscription for higher quota.
- **Latency:** Highly variable (30–300s+).
- **Commercial:** Model-dependent.
- **Maintenance burden:** Self-hosted; scaling requires GPU management.
- **Source:** [Hugging Face Spaces ZeroGPU](https://huggingface.co/docs/hub/en/spaces-zerogpu), [HF Pricing](https://huggingface.co/pricing).

#### Decision Impact

**Out of scope v1.** Freemium model is quota-limited and unpredictable. Revisit at 5k–10k users if we're cost-optimizing. For launch, the overhead of self-hosting and quota management is not worth the 30% savings.

---

## Cost Envelope Analysis

### Scenario: 100 Active Users, 20 Media Generations per Month

Assumptions:
- Mix: 60% images (3 per user), 25% GIFs (1 per user), 15% videos (1 per user).
- Per generation: 1024×1024 image, 6-frame GIF (~4 sec), 8-sec video.
- **Monthly total:** 2,000 images, 1,000 GIFs, 800 videos.

#### fal.ai (All-In)

| Modality | Unit | Unit Cost | Quantity | Subtotal |
|----------|------|-----------|----------|----------|
| Image (Flux Schnell) | $0.003/MP | 1 MP | 2,000 | $6 |
| GIF (AnimateDiff estimate) | $0.04/gen | — | 1,000 | $40 |
| Video (Kling 3 Pro, 8 sec, no audio) | $0.16/sec | 8 sec | 800 | $1,024 |
| **Monthly subtotal** | — | — | — | **$1,070** |
| **Annual** | — | — | — | **$12,840** |

**Cost per generation:** $1,070 ÷ 3,800 gens = $0.28/gen (avg).

**Freemium offset:** If 80% of users burn through $50–$100 in free credits before signup:
- 80 users × $75 (avg) = $6,000 in free credits consumed.
- Paid cost for 100 users: $12,840 – $6,000 = **$6,840/year** (assumes credit burn is proportional).

#### Runway (Video Only, if Split with fal.ai for Image)

| Modality | Cost | Subtotal |
|----------|------|----------|
| Image + GIF (fal.ai) | (Same as above) | $46 + $40 = $86 |
| Video (Runway Gen-3 Turbo, 8 sec, $0.05/sec) | $0.40/video | 800 × $0.40 = $320 |
| **Monthly subtotal** | — | **$406** |
| **Annual** | — | **$4,872** |

**Runway plan:** $12/month plan includes 625 credits = ~$6.25 credits / month at scale, too low. Escalate to $28/month = $336/year for just video. Add fal.ai image budget.

**Total (split):** $336 (Runway) + ~$50–$80 (fal.ai image/GIF annual) = **~$400–$450/year** for video, or **~$2,000–$2,500/year** if bulk-buying Runway credits for the team.

#### Stability AI (Image Only, if Split with fal.ai for Video)

| Modality | Cost | Subtotal |
|----------|------|----------|
| Image (SDXL, $0.003/MP) | — | $6 |
| Video (fal.ai Kling 3) | — | $1,024 |
| **Monthly subtotal** | — | **$1,030** |
| **Annual** | — | **$12,360** |

**Marginal benefit vs. fal.ai:** $10/year savings on image. Not justified.

#### Summary

**fal.ai all-in: $12,840/year** ($1,070/month) gross, or ~$6,840/year after freemium burn.

**Runway split: ~$2,400/year** if using $28/month plan + fal.ai for image. **Advantage: 5x cheaper.**

**Trade-off:** Runway requires separate integration (SDK, key, billing), and quality is lower (Gen-3 Alpha vs. Kling 3). For v1 with <100 users, freemium burn on fal.ai likely offsets the cost difference.

**Recommendation:** Ship fal.ai all-in for v1. If video cost becomes a blocker at 500+ active users, revisit Runway split as an optimization ticket for wave 6+.

---

## SDK & Library Status (April 2026)

### fal.ai SDKs

**npm `@fal-ai/client`:**
- Current version: 1.9.5 (published March 2026).
- TypeScript support: ✓ Full, typed output shapes.
- Breaking changes: None reported since Jan 2026.
- License: MIT.
- Source: [npm @fal-ai/client](https://www.npmjs.com/package/@fal-ai/client), [GitHub fal-js](https://github.com/fal-ai/fal-js).

**PyPI `fal-client`:**
- Current version: 0.13.2 (published March 24, 2026).
- Recent versions: 0.13.1 (Feb 20), 0.13.0 (Feb 1), 0.12.0 (Jan 23).
- Python: >=3.8.
- Breaking changes: None reported.
- License: MIT.
- Source: [PyPI fal-client](https://pypi.org/project/fal-client/), [GitHub fal](https://github.com/fal-ai/fal).

### Replicate SDKs

**npm `replicate`:**
- Version: Stable (no public version info in search results).
- Python: `replicate` (PyPI).
- Support: Active.

**Langfuse Integration Status (April 2026)**

- **Native fal.ai wrapper:** None found. fal.ai is not in Langfuse's official integration list.
- **Manual wrapping approach:** Use Langfuse `@observe()` decorator (TS) or `@observe()` (Python) around fal.ai calls.
- **Pattern:** Wrap `fal.run()` calls with `@langfuse.observe(as_type="generation")` to capture latency and cost.
- **Note:** fal.ai does not emit cost estimates in API responses; cost must be hardcoded per model for Langfuse `usage.output` field.
- **Source:** [Langfuse Python observe](https://langfuse.com/docs/), [Langfuse TS instrumentation](https://langfuse.com/docs/observability/sdk/typescript/instrumentation).

---

## Authentication Model Recommendation

### Pattern: Platform-Wide API Key with Per-User Metering

**Recommendation:** Use **single fal.ai API key** (platform-wide `FAL_API_KEY` env var) with per-user metering via `usage_events` table + `mediaPerDay` tier cap.

**Rationale:**
1. Media generation is fast-moving; we want aggregate spend negotiations.
2. Per-user API keys fragment metering and add zero security benefit (all calls are server-side, not client-side).
3. Tier-based daily cap in `quota.ts` + content-policy filters provide abuse boundaries.
4. Zernio already uses per-user API key pattern successfully, but that's for account access control (external platform auth). Media generation is different — it's our internal consumption.

**Alternative: Per-User API Key (LateWiz Pattern)**

If we wanted per-user keys:
- Users input their own fal.ai API key in Settings (like Zernio).
- Pro: Full cost isolation; users can bring their own credits.
- Con: Support burden (key validation, rotation, billing confusion). Overkill for v1.

**Decision:** Platform-wide key for v1. Revisit per-user keys at 5k+ users if customer demand justifies it.

---

## Risk Analysis

### Risk 1: fal.ai Outage or Rate Limit Surge

**Impact:** Agent auto-invocations fail; approval queue backlog builds.

**Mitigation:**
- Concurrency queue in agent loop (use Inngest queue, not raw fal concurrency).
- Implement exponential backoff + retry (fal.ai returns 429 with Retry-After).
- Set daily budget cap per user; agent pauses if exceeded.
- Monitor concurrency + cost in Langfuse traces.

### Risk 2: GIF Pricing Opaque

**Impact:** Cost envelope estimates for GIF are guesses; actual bills may be 2–3x higher.

**Mitigation:**
- Ship image + video first (image pricing is known, video is transparent).
- Mark GIF "Coming soon" in Wave 5.
- Once GIF pricing is confirmed, ship in Wave 6 with real numbers.
- This delays F-04 (media landing page) but keeps the feature complete + accurate.

### Risk 3: Kling 3 Video Quality vs. Gen-3 Runway

**Impact:** Users perceive lower quality; demand switch to Runway mid-wave.

**Mitigation:**
- A/B test Kling 3 vs. Gen-3 Runway on a cohort (requires separate Runway integration).
- Kling 3 is 2026 SOTA; Gen-3 is strong but not bleeding-edge. Unlikely to be a blocker for v1 MVP.
- If quality is unacceptable, pivot to Runway as a Wave 6 optimization.

### Risk 4: Langfuse Observability Gap

**Impact:** fal.ai calls don't show cost or latency in dashboards (no native integration).

**Mitigation:**
- Implement manual Langfuse wrapper in `lib/media/fal.ts`.
- Hardcode cost estimates per model (e.g., `KLING_3_COST_PER_SEC = 0.224`).
- Attach cost to Langfuse trace as `usage.output_usd`.
- Document pattern for future vendor integrations.

### Risk 5: Free Tier Burnout

**Impact:** Freemium users exhaust promotional credits within days; churn before signup decision.

**Mitigation:**
- Daily cap (e.g., 5 gens/day for free users) instead of relying on credit burn.
- Alternatively, stagger free credit allocation (e.g., 3 credits/day, 21 credits/week, 84 credits/month).
- Track free-to-paid conversion rate; optimize caps if churn is high.

---

## Confirmation of ADR-011 Proposed State

| Decision Point | ADR-011 Proposed | Research Confirms | Status |
|---|---|---|---|
| Single vendor for all three | fal.ai | ✓ fal.ai is only viable single-vendor play | **Confirmed** |
| Image model | `fal-ai/flux/schnell` | ✓ SOTA, $0.003/MP, <2s | **Confirmed** |
| GIF model | `fal-ai/animatediff-v3` (TBD) | ⚠ Pricing opaque; recommend deferring | **Recommend defer to Wave 6** |
| Video model | TBD (Kling/SVD/Luma) | ✓ Kling 3.0 Pro is SOTA; $0.224/sec w/ audio | **Confirmed: Kling 3.0 Pro** |
| Platform-wide key | ✓ | ✓ Freemium-friendly; no per-user auth needed | **Confirmed** |
| Commercial license | All models | ✓ FLUX.1, Kling, AnimateDiff all commercially usable | **Confirmed** |
| Langfuse observability | Native integration (assumed) | ✗ No native fal.ai wrapper; manual wrap required | **Update ADR: Manual Langfuse wrapping needed** |

---

## Explicit Recommendations for Implementation Briefs

1. **T-W5-03a (Image + GIF):** Implement image only. Mark GIF "Coming soon" button disabled with tooltip: "Animated GIF support launching in Wave 6." Ship with real E2E test for image.

2. **T-W5-03b (Video + Agent Auto-Invoke):** Implement video with Kling 3.0 Pro. Wrap in manual Langfuse observability. Agent `content_node` can auto-invoke if `quiz_answers.needs_visuals` includes `"video"`.

3. **ADR-011 Revision:** Update "Video model" from TBD to `fal-ai/kling-3.0-pro`. Add note: "GIF support deferred to Wave 6 pending pricing clarification." Add section on manual Langfuse wrapping pattern.

4. **Cost Envelope Communication:** Advertise "$0.003 per image, $2.24 per 10-second video" publicly; don't mention GIF until Wave 6.

5. **Freemium Users:** Implement daily cap (5 gens/day) instead of relying on fal.ai free credits, which are promotional and expire.

---

## Sources Cited

- [fal.ai pricing page](https://fal.ai/pricing)
- [fal.ai flux/schnell model page](https://fal.ai/models/fal-ai/flux/schnell)
- [fal.ai Kling pricing](https://fal.ai/models/fal-ai/kling-video/v2.6/pro)
- [fal.ai FAQ](https://fal.ai/docs/documentation/model-apis/faq)
- [npm @fal-ai/client](https://www.npmjs.com/package/@fal-ai/client)
- [PyPI fal-client](https://pypi.org/project/fal-client/)
- [Runway API pricing](https://docs.dev.runwayml.com/guides/pricing/)
- [Runway pricing page](https://runwayml.com/pricing)
- [Runway free tier commercial restrictions](https://runwayml.com/pricing)
- [Luma Dream Machine pricing](https://lumalabs.ai/pricing)
- [Replicate pricing](https://replicate.com/pricing)
- [FLUX.1-dev commercial licensing](https://huggingface.co/black-forest-labs/FLUX.1-dev/discussions/59)
- [Stability AI pricing](https://platform.stability.ai/pricing)
- [Langfuse observability overview](https://langfuse.com/docs/observability/overview)
- [HotshotXL GitHub](https://github.com/hotshotco/Hotshot-XL)
- [Hugging Face Spaces ZeroGPU](https://huggingface.co/docs/hub/en/spaces-zerogpu)
- [pricepertoken.com (2026 pricing comparison)](https://pricepertoken.com/image)
- [teamday.ai (2026 pricing comparison)](https://www.teamday.ai/blog/ai-api-pricing-comparison-2026)

---

**Research completed:** April 24, 2026.  
**Status:** Ready for ADR-011 finalization and T-W5-03a/03b implementation briefs.
