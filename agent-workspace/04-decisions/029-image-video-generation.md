# ADR-029 — Image & video generation providers

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Depends on research:** `agent-workspace/05-research/image-video-providers-2026-04-25.md`.

## Context
User mandate: "top class image/video", always with a choice between (a) trusted third-party API-key (BYOK) and (b) local-run (self-hosted inference). Core-path invariant: must work without any paid SaaS. Live 2026-04-25 scout confirmed **no drop-in OSS provider-agnostic layer covers our required set** — LiteLLM covers OpenAI image/Sora + Vertex Veo but misses Runway, Luma, Kling, Pika, fal-direct, BFL-direct, and ComfyUI local.

## Decision
**A thin in-house `MediaProvider` adapter interface. Three adapter families (BYOK-API, platform-key-API-with-margin, local-run). LiteLLM used where it covers; direct SDKs where it doesn't; ComfyUI REST for local.**

### Interface
```python
class MediaProvider(Protocol):
    capabilities: set[Literal["image","video","image-edit","video-edit"]]
    async def generate(self, req: MediaRequest) -> MediaJob: ...
    async def poll(self, job_id: str) -> MediaJob: ...
    async def cancel(self, job_id: str) -> None: ...
```
`MediaRequest` carries a provider-agnostic prompt + size/duration/style params + a per-call `key_source` (`platform` | `byok` | `local`). Adapters translate to their native API. `MediaJob` is polled (most video providers are async) and final assets are stored in the run's Storage folder.

### v1 adapter set

**Image — BYOK (primary):**
- `FalAdapter` — fal.ai covers FLUX, Ideogram, Recraft, SDXL in one key. Broad menu + generous free tier. **Default for image BYOK.**
- `BFLAdapter` — Black Forest Labs direct (FLUX) as secondary BYOK.
- `OpenAIImagesAdapter` — via LiteLLM.

**Image — Local (primary):**
- `ComfyUIAdapter` — talks to a user-run ComfyUI instance over REST. Default workflow: **FLUX.1-schnell** (Apache-2.0, commercial-safe, 6–12 GB VRAM). Fallback workflow: SDXL. FLUX.1-dev / Krea-dev are opt-in only and carry a non-commercial license badge in the UI.
- No local adapter runs inside the core `docker-compose.yml` (GPU requirement). Documented in `docker-compose.optional.yml` as a separate GPU-enabled profile.

**Video — BYOK (primary):**
- `RunwayAdapter` — most reliable, clean per-second pricing. Default.
- `LumaAdapter`, `FalVideoAdapter` (for Pika/Kling via fal) as alternatives.
- `SoraAdapter` — via LiteLLM. Included but flagged "volatile" in UI based on scout note.

**Video — Local (primary):**
- `ComfyUIVideoAdapter` — default workflow: **Wan 2.1 1.3B** (Apache-2.0, 8 GB VRAM). Quality-tier workflow: HunyuanVideo 1.5 (16 GB+).

### LiteLLM role
- For image/video, LiteLLM is used **only for the providers it natively supports** (OpenAI Images/Sora, Vertex Veo, ModelsLab). Everything else uses a direct SDK or HTTP adapter. We do **not** route all media traffic through LiteLLM — its router would lie about coverage.
- Metering and key management still happen through the same meter+cap layer (ADR-024), implemented as a shared middleware that wraps every `MediaProvider.generate` call regardless of whether it goes via LiteLLM.

### Rejected providers / red flags (from scout, for record)
- **Stability AI hosted endpoints** (SD 1.6, SVD) — shut down 2025-07-24. Not used.
- **Pika standalone API** — no public API; production access via fal only. We do not default to it.
- **FLUX.1 [dev] / Krea-dev** — non-commercial weights. Local adapter defaults to FLUX.1-schnell; dev/Krea gated behind user-opt-in toggle with a clear license warning.
- **Kling** — historic 3-month prepaid minimum; verify before enabling BYOK adapter.

## Alternatives considered
1. **Single hosted provider as default (e.g. fal.ai for everything).** Rejected — violates core-path invariant and creates vendor lock-in.
2. **Route everything through LiteLLM.** Rejected — coverage gap would force us to lie about capabilities.
3. **Defer image/video to v2.** Rejected — content goals (F-08 IG, future X/LinkedIn) need at least image generation in v1.
4. **Build the abstraction on Replicate Cog.** Rejected — Cog is a packaging format, not a router; would tie us to Replicate.

## Consequences
- `rova-agent/src/rova_agent/media/` is a new module: protocol + adapter implementations + test fakes. Adapters are loaded by a capability registry at boot.
- `docker-compose.yml` (core) contains **no** media provider. The default out-of-the-box experience has image/video disabled until a user supplies a BYOK key or runs the optional GPU profile. UI surfaces "Add a key or run locally" per `PRINCIPLES.md §3` (not a dead button).
- `docker-compose.optional.yml` grows a `comfyui` service with GPU profile. `scripts/build.sh` skips it unless `--with-gpu`.
- Scout's license warnings must be surfaced in the UI every time a user picks a non-commercial local model. This is a `rova-security` review item.
- Every media job writes a `usage_events` row identical in shape to LLM calls (role `rova-content-image` or `rova-content-video`).

## References
- `agent-workspace/05-research/image-video-providers-2026-04-25.md`
- `agent-workspace/00-plan/10-architecture-v2.md` §4.10
- ComfyUI: https://github.com/comfyanonymous/ComfyUI
- fal.ai: https://fal.ai/
- Black Forest Labs: https://blackforestlabs.ai/
- Runway: https://dev.runwayml.com/
