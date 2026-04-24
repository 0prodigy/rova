/**
 * fal.ai thin-typed wrapper.
 *
 * Ticket: T-W5-03a.
 * ADR: 04-decisions/ADR-011-media-generation-stack.md.
 *
 * Per PRINCIPLES.md §2 ("don't wrap vendor infra"), we call the fal.ai SDK
 * directly with one typed function per modality. No class. No DI. No retry
 * class. Just functions.
 *
 * Langfuse observability is applied inline (see trace helper in
 * `./observability.ts`). If LANGFUSE_* env vars are absent, traces no-op.
 *
 * GIF generation is deferred to Wave 6 — see ADR-011 and research doc
 * `agent-workspace/05-research/media-gen-freemium-2026.md` for rationale.
 * The `generateGif` function throws so callers get a clear signal.
 */

import { fal } from "@fal-ai/client";
import {
  MediaGenerationError,
  dimensionsFor,
  KLING_3_PRO_COST_PER_SECOND_USD,
  VIDEO_DEFAULT_DURATION_S,
  VIDEO_MAX_DURATION_S,
  VIDEO_MIN_DURATION_S,
  type AspectRatio,
  type VideoAspectRatio,
} from "./types";
import { startMediaTrace } from "./observability";

// ── Model defaults + cost table ──────────────────────────────────────────────

const DEFAULT_IMAGE_MODEL = "fal-ai/flux/schnell";
// fal.ai Flux Schnell pricing: $0.003 per megapixel.
const FLUX_COST_PER_MP_USD = 0.003;

/**
 * fal.ai Kling 3 Pro — state-of-art short video (2026) per research doc
 * `agent-workspace/05-research/media-gen-freemium-2026.md`. Produces 3-10s clips
 * at up to 1080p. Billed at $0.224/s (ADR-011). Latency p50 ~30-60s, so the
 * route sets maxDuration=180 and we poll via `fal.subscribe` — no fire-and-forget.
 */
const DEFAULT_VIDEO_MODEL = "fal-ai/kling-video/v2/pro/text-to-video";

// ── Key presence guard ───────────────────────────────────────────────────────

function getFalKeyOrThrow(): string {
  const key = process.env.FAL_API_KEY ?? process.env.FAL_KEY;
  if (!key) {
    throw new MediaGenerationError(
      "missing_api_key",
      "FAL_API_KEY is not set — media generation is unavailable in this deployment."
    );
  }
  return key;
}

function configureFal() {
  fal.config({ credentials: getFalKeyOrThrow() });
}

// ── Public API ───────────────────────────────────────────────────────────────

export interface GenerateImageOptions {
  prompt: string;
  aspect_ratio?: AspectRatio;
  /** Override the default Flux Schnell if needed. */
  model?: string;
}

export interface GenerateImageResult {
  url: string;           // fal-hosted temporary CDN URL
  cost_usd: number;
  width: number;
  height: number;
  model: string;
  request_id?: string;
  mime_type: string;
}

/**
 * Generate a single image via fal.ai.
 *
 * Returns a fal-hosted temporary CDN URL; the caller must download + upload
 * to Supabase Storage (see `./storage.ts`).
 *
 * Retries on 429/5xx via fal SDK's internal retry (we defer to the SDK rather
 * than re-implement).
 */
export async function generateImage(
  opts: GenerateImageOptions
): Promise<GenerateImageResult> {
  const prompt = sanitizePrompt(opts.prompt);
  const ratio: AspectRatio = opts.aspect_ratio ?? "1:1";
  const { width, height } = dimensionsFor(ratio);
  const model = opts.model ?? DEFAULT_IMAGE_MODEL;

  configureFal();

  const trace = startMediaTrace({
    model,
    kind: "image",
    prompt,
    extra: { aspect_ratio: ratio, width, height },
  });

  const started = Date.now();
  try {
    // fal.subscribe polls the queue endpoint until the job completes.
    // `flux/schnell` accepts { prompt, image_size, num_images, ... }.
    const result = (await fal.subscribe(model, {
      input: {
        prompt,
        image_size: { width, height },
        num_images: 1,
        enable_safety_checker: true,
      },
      logs: false,
    } as unknown as Parameters<typeof fal.subscribe>[1])) as unknown as {
      data?: {
        images?: Array<{ url: string; width?: number; height?: number; content_type?: string }>;
      };
      requestId?: string;
    };

    const first = result?.data?.images?.[0];
    if (!first?.url) {
      throw new MediaGenerationError(
        "empty_result",
        "fal.ai returned no image",
        result
      );
    }

    const mp = (width * height) / 1_000_000;
    const costUsd = Math.round(mp * FLUX_COST_PER_MP_USD * 1_000_000) / 1_000_000;

    trace.finish({
      latency_ms: Date.now() - started,
      cost_usd: costUsd,
      output: { url: first.url },
    });

    return {
      url: first.url,
      cost_usd: costUsd,
      width: first.width ?? width,
      height: first.height ?? height,
      model,
      request_id: result?.requestId,
      mime_type: first.content_type ?? "image/jpeg",
    };
  } catch (err) {
    trace.finish({
      latency_ms: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    });
    if (err instanceof MediaGenerationError) throw err;
    throw new MediaGenerationError(
      "vendor_error",
      err instanceof Error ? err.message : "fal.ai request failed",
      err
    );
  }
}

/**
 * GIF generation is deferred to Wave 6 — see ADR-011.
 * Research found no published pricing for fal.ai GIF endpoints; shipping
 * without cost clarity would violate PRINCIPLES §3 (billing math correctness).
 */
export async function generateGif(): Promise<never> {
  throw new MediaGenerationError(
    "not_implemented",
    "GIF generation is deferred to Wave 6 — see ADR-011 and research doc media-gen-freemium-2026.md"
  );
}

// ── Video generation ─────────────────────────────────────────────────────────

export interface GenerateVideoOptions {
  prompt: string;
  /** 3–10 seconds; capped server-side. Defaults to 5. */
  duration_s?: number;
  aspect_ratio?: VideoAspectRatio;
  /** Override the default Kling 3 Pro model if needed. */
  model?: string;
}

export interface GenerateVideoResult {
  url: string;
  cost_usd: number;
  duration_s: number;
  width: number | null;
  height: number | null;
  model: string;
  request_id?: string;
  mime_type: string;
}

/**
 * Generate a short-form video via fal.ai Kling 3 Pro.
 *
 * Latency: 30–60s typical. We call `fal.subscribe` which polls the queue —
 * the Next.js route that calls us must set `export const maxDuration = 180`.
 *
 * Cost math: seconds * $0.224 (with audio). Rounded to 6 decimals for the
 * usage_events.cost_usd numeric(10,6) column.
 */
export async function generateVideo(
  opts: GenerateVideoOptions
): Promise<GenerateVideoResult> {
  const prompt = sanitizePrompt(opts.prompt);
  const durationRaw = opts.duration_s ?? VIDEO_DEFAULT_DURATION_S;
  const duration_s = Math.max(
    VIDEO_MIN_DURATION_S,
    Math.min(VIDEO_MAX_DURATION_S, Math.round(durationRaw))
  );
  const ratio: VideoAspectRatio = opts.aspect_ratio ?? "16:9";
  const model = opts.model ?? DEFAULT_VIDEO_MODEL;

  configureFal();

  const trace = startMediaTrace({
    model,
    kind: "video",
    prompt,
    extra: { aspect_ratio: ratio, duration_s },
  });

  const started = Date.now();
  try {
    // Kling 3 Pro accepts { prompt, duration, aspect_ratio, ... }. It returns
    // a `video` object ({ url, content_type }) — shape varies slightly between
    // providers inside fal's router, so we parse defensively.
    const result = (await fal.subscribe(model, {
      input: {
        prompt,
        duration: String(duration_s),
        aspect_ratio: ratio,
      },
      logs: false,
    } as unknown as Parameters<typeof fal.subscribe>[1])) as unknown as {
      data?: {
        video?: { url?: string; content_type?: string; file_size?: number };
        width?: number;
        height?: number;
      };
      requestId?: string;
    };

    const video = result?.data?.video;
    if (!video?.url) {
      throw new MediaGenerationError(
        "empty_result",
        "fal.ai returned no video",
        result
      );
    }

    const costUsd =
      Math.round(duration_s * KLING_3_PRO_COST_PER_SECOND_USD * 1_000_000) /
      1_000_000;

    trace.finish({
      latency_ms: Date.now() - started,
      cost_usd: costUsd,
      output: { url: video.url, duration_s },
    });

    return {
      url: video.url,
      cost_usd: costUsd,
      duration_s,
      width: result?.data?.width ?? null,
      height: result?.data?.height ?? null,
      model,
      request_id: result?.requestId,
      mime_type: video.content_type ?? "video/mp4",
    };
  } catch (err) {
    trace.finish({
      latency_ms: Date.now() - started,
      error: err instanceof Error ? err.message : String(err),
    });
    if (err instanceof MediaGenerationError) throw err;
    throw new MediaGenerationError(
      "vendor_error",
      err instanceof Error ? err.message : "fal.ai video request failed",
      err
    );
  }
}

// ── Prompt sanitization (10-LOC regex per brief §Guardrails) ─────────────────

/**
 * Strip obvious prompt-injection markers and cap at 500 chars.
 * Keep dependency-free; the brief explicitly calls for inline regex.
 */
export function sanitizePrompt(raw: string): string {
  if (!raw || typeof raw !== "string") {
    throw new MediaGenerationError("invalid_prompt", "Prompt is required");
  }
  const cleaned = raw
    .replace(/\n{2,}\s*(system|assistant|user)\s*:/gi, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/<\/?(system|prompt|instructions?)[^>]*>/gi, " ")
    .trim();
  if (!cleaned) {
    throw new MediaGenerationError("invalid_prompt", "Prompt is empty after sanitization");
  }
  if (cleaned.length > 500) {
    return cleaned.slice(0, 500);
  }
  return cleaned;
}
