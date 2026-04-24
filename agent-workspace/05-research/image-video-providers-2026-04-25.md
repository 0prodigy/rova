# Image & Video Generation Providers — Scout Report

**Date:** 2026-04-25
**Author:** rova-haiku-scout
**Purpose:** Input for ADR-029. Survey of BYOK third-party APIs and local-run stacks. Primary-source-cited. Terse.

## Binding constraint (from user)

Rova must offer (a) a trusted BYOK third-party provider path, and (b) a local-run / self-host path. The **core path must work with zero paid SaaS**. Quality matters but cannot block the core.

---

## Part A — Third-party API-key providers (BYOK)

All providers below accept an API key issued to the end user (classic REST BYOK). None require special enterprise contracts for dev-tier access. Prices are list public prices as of Apr 2026.

### A.1 Image

| Provider | Tier | Flagship model | Price (list) | Pricing URL | API docs | Commercial output OK? | Notes |
|---|---|---|---|---|---|---|---|
| **Black Forest Labs (BFL)** | Frontier | FLUX.2 [pro], FLUX Kontext | $0.03/image (FLUX.2 pro, std res); FLUX 1.1 Pro $0.04/img | [bfl.ai/pricing](https://bfl.ai/pricing) | [docs.bfl.ml](https://docs.bfl.ml/quick_start/pricing) | Yes (commercial via BFL API) | Model creators. Also distributed via Azure AI Foundry. |
| **fal.ai** | Frontier (router) | FLUX.2 pro ($0.03/MP), FLUX dev ($0.025/img), FLUX Schnell ($0.003/img), Pika, Ideogram, Recraft | pay-as-you-go | [fal.ai/pricing](https://fal.ai/pricing) | [docs.fal.ai](https://docs.fal.ai/platform-apis/v1/models/pricing) | Yes (relicensed on fal) | Multi-model router. Hosts Pika, Ideogram, Recraft, FLUX, etc. Free tier with credits. |
| **Replicate** | Frontier (router) | Flux Schnell ~$0.03/img, Flux 1.1 Pro, WAN, HunyuanVideo | per-output or per-second | [replicate.com/pricing](https://replicate.com/pricing) | [replicate.com/docs](https://replicate.com/docs/topics/models/official-models) | Yes | Router, generally more expensive than direct APIs. Reliable. |
| **OpenAI (gpt-image-1)** | Frontier | gpt-image-1 | ~$0.02 low / $0.07 med / $0.19 high per image; gpt-image-1 mini $0.005–0.052 | [openai.com/api/pricing](https://openai.com/api/pricing/) | [developers.openai.com](https://developers.openai.com/api/docs/pricing) | Yes | Strong prompt fidelity + text rendering. Highest per-image cost at quality tier. |
| **Ideogram** | Strong | Ideogram v3 | Turbo $0.03/img; Quality $0.09/img | [ideogram.ai/features/api-pricing](https://ideogram.ai/features/api-pricing) | [developer.ideogram.ai](https://developer.ideogram.ai/ideogram-api/api-setup) | Yes | Best-in-class text-in-image. Default rate limit 10 in-flight. |
| **Recraft** | Strong | Recraft V3 | $0.04/raster, $0.08/vector | [recraft.ai/docs/api-reference/pricing](https://www.recraft.ai/docs/api-reference/pricing) | [recraft.ai/api](https://www.recraft.ai/api) | Yes (commercial rights on all plans) | Only API with native SVG output. Prepaid non-refundable packs. |
| **Stability AI** | Mid (declining) | SDXL / SD3 | SD 1.6 + Stable Video Diffusion APIs **deprecated 2025-07-24**; SDXL remains | [platform.stability.ai](https://platform.stability.ai/docs/api-reference) | same | Varies | **RED FLAG:** strategic pivot to enterprise; docs reported stale; indie-developer focus weakening. See ‡ below. |

‡ **Stability AI red flag:** Platform did not shut down, but discontinued SD 1.6 and Stable Video Diffusion endpoints on 2025-07-24. Reports of stale docs, slower dev support, enterprise-first pricing shift ([Stability status](https://stabilityai.instatus.com/), [stability.ai/api-pricing-update-25](https://stability.ai/api-pricing-update-25), [modelslab](https://modelslab.com/blog/alternatives/stability-ai-api-alternatives-2026)). Treat as declining.

### A.2 Video

| Provider | Tier | Flagship model | Price (list) | Pricing URL | API docs | Commercial output OK? | Notes |
|---|---|---|---|---|---|---|---|
| **OpenAI Sora 2 / Sora 2 Pro** | Frontier | Sora 2, Sora 2 Pro | $0.10/s (720p), Pro $0.30/s (720p) / $0.50/s (1024p) | [openai.com/api/pricing](https://openai.com/api/pricing/) | [developers.openai.com/api/docs/guides/video-generation](https://developers.openai.com/api/docs/guides/video-generation) | Yes | API live since 2025-09-30. ChatGPT-web free-tier access removed 2026-01-10 (API unaffected). |
| **Runway** | Frontier | Gen-4, Gen-4 Turbo | Gen-4: 10–12 credits/s @ $0.01/credit = $0.10–0.12/s; Turbo: 5 credits/s = $0.05/s; 4K upscale: $0.02/s | [docs.dev.runwayml.com/guides/pricing](https://docs.dev.runwayml.com/guides/pricing/) | same | Yes | Stable, production-proven. |
| **Luma Dream Machine** | Frontier | Ray-2 / Dream Machine | $0.32 per million pixels generated | [lumalabs.ai/pricing](https://lumalabs.ai/pricing) | [lumalabs.ai/learning-hub](https://lumalabs.ai/learning-hub/dream-machine-support-pricing-information) | Yes | Web & API credits separate — do not transfer. |
| **Kling AI** | Frontier | Kling 3.0 / Kling O3 | Text-to-video / image-to-video from $0.075/s; reference/edit from $0.1125/s | [klingai.com/global/dev/pricing](https://klingai.com/global/dev/pricing) | same | Yes | API historically required 3-month prepaid commitment; per-second pricing for 3.0/O3 now posted. Verify current minimums. |
| **Pika** | Strong | Pika 2.2 | Via fal.ai routing | [pika.art/api](https://pika.art/api), [fal.ai](https://fal.ai/) | same | Yes | No standalone public API — production API hosted on **fal.ai**. Pikaffects/lip-sync/SFX are UI-only. |
| **Stability AI Video** | (deprecated) | Stable Video Diffusion API | — | — | — | — | **Endpoint shut down 2025-07-24.** Use open weights locally instead. |

### A.3 BYOK notes

Every provider above issues per-user API keys via dashboard signup. Rova can adopt the same pattern used for Zernio: user pastes key in Settings, stored encrypted in `profiles`, used server-side. None of these require OAuth.

---

## Part B — Local-run / self-host

| Stack | Modality | Flagship open weight | Min VRAM (optimised) | Recommended VRAM | Weights license | Docker / one-command? | Source |
|---|---|---|---|---|---|---|---|
| **ComfyUI + FLUX.1-dev / Krea** | Image | FLUX.1-dev, FLUX.1-Krea-dev | 6 GB (GGUF Q4) | 16–24 GB (FP16) | **Non-commercial** (FLUX.1 [dev] Non-Commercial License v2.0); commercial requires BFL license | ComfyUI Docker available; one-click installers exist | [huggingface.co/black-forest-labs/FLUX.1-Krea-dev](https://huggingface.co/black-forest-labs/FLUX.1-Krea-dev), [bfl.ai/licensing](https://bfl.ai/licensing) |
| **ComfyUI + FLUX.1-schnell** | Image | FLUX.1-schnell | 6–8 GB | 12–16 GB | **Apache-2.0** (commercial OK) | same | [github.com/black-forest-labs/flux](https://github.com/black-forest-labs/flux) |
| **ComfyUI + SDXL** | Image | SDXL base/refiner | 6 GB | 10–12 GB | CreativeML OpenRAIL-M (commercial OK with conditions) | yes | — |
| **AUTOMATIC1111 / InvokeAI** | Image | SDXL, SD3 | 6 GB | 10–12 GB | as above | InvokeAI ships Docker | — |
| **HunyuanVideo 1.5** | Video | HunyuanVideo-1.5 (8.3B) | 14 GB with offload; GGUF as low as 6–8 GB | 16–24 GB (RTX 3090/4080/4090) | Tencent open-weights (commercial permitted in release terms; confirm per license file) | ComfyUI node; Docker examples | [github.com/Tencent-Hunyuan/HunyuanVideo-1.5](https://github.com/Tencent-Hunyuan/HunyuanVideo-1.5) |
| **Wan 2.1 (Alibaba)** | Video | Wan2.1-T2V-14B and 1.3B | 8.19 GB (1.3B lightweight) | 16–24 GB (14B) | **Apache-2.0** | ComfyUI workflow; HF weights | [github.com/Wan-Video](https://github.com/Wan-Video), [Alibaba announcement](https://www.alibabacloud.com/blog/alibaba-unveils-its-latest-open-source-video-generation-model_602167) |
| **CogVideoX / CogVideoX-1.5** | Video | CogVideoX-5B, CogVideoX1.5-5B-I2V | 12 GB (2B) | 16 GB (5B) | Open (CogVideoX License, commercial allowed) | ComfyUI nodes; HF | [github.com/zai-org/CogVideo](https://github.com/zai-org/CogVideo) |
| **Open-Sora 2.0** | Video | Open-Sora 2.0 (11B) | ~24 GB | 40+ GB | Apache-2.0 | HF weights + training code | [github.com/hpcaitech/Open-Sora](https://github.com/hpcaitech/Open-Sora) |
| **LTX-Video / Allegro** | Video | LTX-Video | 12 GB | 12–16 GB | Open | ComfyUI | [insiderllm.com local guide](https://insiderllm.com/guides/local-ai-video-generation/) |

**ComfyUI is the de facto local runtime** for both image and flagship open-weight video models. It has a documented HTTP API mode and a large node ecosystem.

**Commercial-use quick take (local path):** FLUX.1-schnell, SDXL, Wan 2.1, CogVideoX, Open-Sora 2.0 are commercial-OK out of the box. FLUX.1-dev / Krea-dev are **not** for commercial use without a BFL license.

---

## Part C — Provider-agnostic orchestration layer

Short answer: **no mature LiteLLM-equivalent exists specifically for image/video yet.** Partial options:

| Option | What it is | Covers what today | Source |
|---|---|---|---|
| **LiteLLM** (image & video endpoints) | The existing text router has been extended with `image_generation()` and OpenAI-spec video endpoints; adds Vertex Veo, Gemini Veo, OpenAI Sora, ModelsLab (image + video). | OpenAI image, Vertex/Gemini Veo, Sora, ModelsLab. No native FLUX/BFL, Runway, Luma, Kling, Pika, Ideogram, Recraft adapters as of Apr 2026. | [docs.litellm.ai/docs/image_generation](https://docs.litellm.ai/docs/image_generation), [docs.litellm.ai/docs/videos](https://docs.litellm.ai/docs/videos), [github.com/BerriAI/litellm/issues/15177](https://github.com/BerriAI/litellm/issues/15177) |
| **fal.ai** (as a layer) | Vendor router with one key that proxies to FLUX, Pika, Ideogram, Recraft, Kling, Luma, HunyuanVideo, WAN, etc. Not OSS, but single-API. | Broad image + video. | [fal.ai](https://fal.ai/) |
| **Replicate** | Same shape as fal — unified API to many models. Not OSS. | Broad image + video. | [replicate.com](https://replicate.com/) |
| **HuggingFace diffusers + Inference Endpoints** | Python lib (local) + hosted endpoints. Image-only practical today; diffusers has video pipelines but ergonomics are rough. | Local + managed. | — |
| **ComfyUI API mode** | ComfyUI exposes REST/WebSocket API for its graphs — usable as a unified local driver for any model ComfyUI supports (SDXL, FLUX, HunyuanVideo, Wan, CogVideoX, LTX). | Local multi-model. | [comfyui-wiki.com](https://comfyui-wiki.com/) |
| **Eden AI, Portkey, OpenRouter** | AI gateways; expanding into image/video. OpenRouter hosts Sora 2 Pro and FLUX.2 Pro. Coverage still patchy. | Partial. | [openrouter.ai](https://openrouter.ai/) |

**Verdict:** there is no drop-in OSS layer that covers both BYOK API routing and local (ComfyUI) dispatch uniformly. LiteLLM is the closest trajectory but is missing the video providers Rova cares about (Runway, Luma, Kling, Pika). A thin in-house adapter interface is probably required; LiteLLM can be dropped in *behind* it for the providers it already supports.

---

## Red flags

- **Stability AI:** SD 1.6 + Stable Video Diffusion API endpoints shut down 2025-07-24. Strategic pivot to enterprise; stale docs, slow dev support. Do not make it a default.
- **Pika:** no standalone public API of its own — entirely hosted on fal.ai for programmatic use. Feature parity with the web UI is partial (Pikaffects, lip-sync, SFX missing via API).
- **FLUX.1 [dev] / Krea-dev weights:** non-commercial license. If Rova runs these locally for paying users, BFL commercial license is required. FLUX.1-schnell (Apache-2.0) is the commercial-safe local Flux.
- **Kling API:** historic 3-month prepaid minimums; verify current terms before committing.
- **Sora:** ChatGPT free-tier web access removed 2026-01-10. API pricing unchanged but consumer perception muddled.
- **LiteLLM multimodal adapters:** video endpoints are new (2026) and limited to Vertex Veo, Gemini Veo, OpenAI Sora, ModelsLab. Do not assume parity with text routing coverage.

---

## Planner recommendation input (≤10 lines)

- **BYOK image default:** **fal.ai** (broad model menu incl. FLUX, Ideogram, Recraft; single key; free tier) with **Black Forest Labs direct** as a secondary for users who want the model-maker.
- **BYOK video default:** **Runway** (most reliable, clear per-second pricing, production-proven) with **Luma** or **fal.ai (Pika/Kling)** as alternatives. Sora 2 API is credible but pricing and content policy are volatile; offer but do not default.
- **Local image stack:** **ComfyUI + FLUX.1-schnell (Apache-2.0) + SDXL** — both commercially safe, both run at 6–12 GB VRAM. Keep FLUX.1-dev/Krea as opt-in with a non-commercial-use banner.
- **Local video stack:** **ComfyUI + Wan 2.1 (Apache-2.0, 8 GB VRAM for 1.3B)** as the primary reference; **HunyuanVideo 1.5** as quality upgrade for 16+ GB users.
- **Provider-agnostic layer:** **No drop-in exists that covers our required providers.** Use LiteLLM where it already covers (OpenAI image/Sora, Vertex Veo) and build a thin in-house adapter interface over it plus direct SDKs for Runway / Luma / fal / ComfyUI-API. Do not adopt fal/Replicate as *the* abstraction — that's vendor lock-in.

---

**Report file:** `/Users/prodigy/prodigy/social-agent/agent-workspace/05-research/image-video-providers-2026-04-25.md`
