/**
 * POST /api/media/generate — on-demand media generation.
 *
 * Tickets: T-W5-03a (image), T-W5-03b (video).
 *
 * Body:
 *   { kind: "image" | "gif" | "video",
 *     prompt: string,
 *     model?: string,
 *     aspect_ratio?: "1:1" | "16:9" | "9:16" | "4:5",
 *     duration_s?: number,          // video only; 3–10s; default 5
 *     run_id?: string,
 *     approval_id?: string }
 *
 * Responses:
 *   201 { asset: MediaAsset, quota?: {...} }
 *   400 malformed input
 *   401 unauthenticated
 *   402 tier does not include video (Launch) — upgrade to unlock
 *   429 daily quota exceeded (image rows or video duration-seconds)
 *   501 kind not implemented (gif only — video goes through below)
 *   502 vendor error
 *
 * Latency note: Kling 3 Pro typically takes 30–60s. `fal.subscribe` polls
 * until the queue completes, so we extend the route's maxDuration to 180s
 * (Vercel soft-limit). Image path completes in <3s so this doesn't regress.
 */

import { NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { generateImage, generateVideo, sanitizePrompt } from "@/lib/media/fal";
import { downloadAndStore } from "@/lib/media/storage";
import { checkMediaQuota, checkVideoQuota } from "@/lib/media/quota";
import {
  MediaGenerationError,
  VIDEO_DEFAULT_DURATION_S,
  VIDEO_MAX_DURATION_S,
  VIDEO_MIN_DURATION_S,
  type AspectRatio,
  type MediaAsset,
  type VideoAspectRatio,
} from "@/lib/media/types";

/** fal.ai Kling 3 Pro can take up to ~120s; allow headroom. */
export const maxDuration = 180;

const VALID_RATIOS: AspectRatio[] = ["1:1", "16:9", "9:16", "4:5"];
const VALID_VIDEO_RATIOS: VideoAspectRatio[] = ["1:1", "16:9", "9:16"];

export async function POST(request: Request) {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  // ── Parse + validate body ──────────────────────────────────────────────────
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const kind = body.kind;
  const prompt = body.prompt;

  if (kind !== "image" && kind !== "gif" && kind !== "video") {
    return NextResponse.json(
      { error: "kind must be one of image|gif|video" },
      { status: 400 }
    );
  }
  if (typeof prompt !== "string" || !prompt.trim()) {
    return NextResponse.json({ error: "prompt is required" }, { status: 400 });
  }

  // GIF deferred to Wave 6 per ADR-011. Video is now live (this ticket).
  if (kind === "gif") {
    return NextResponse.json(
      {
        error:
          "Animated GIF support launching in Wave 6 — see ADR-011 for rationale",
        code: "gif_coming_soon",
      },
      { status: 501 }
    );
  }

  // Extra input sanitization (library also sanitizes but cheap to early-reject).
  let cleanPrompt: string;
  try {
    cleanPrompt = sanitizePrompt(prompt);
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Prompt failed sanitization",
      },
      { status: 400 }
    );
  }

  // ── Missing vendor key → 503 (not a client error) ──────────────────────────
  if (!process.env.FAL_API_KEY && !process.env.FAL_KEY) {
    return NextResponse.json(
      {
        error:
          "Media generation is not configured on this deployment — FAL_API_KEY is not set.",
        code: "not_configured",
      },
      { status: 503 }
    );
  }

  // ── Kind-specific validation + quota ───────────────────────────────────────
  let videoDurationSeconds = 0;
  let videoAspectRatio: VideoAspectRatio | undefined;
  let imageAspectRatio: AspectRatio | undefined;

  if (kind === "video") {
    const rawDuration = body.duration_s ?? body.durationSeconds;
    const duration =
      typeof rawDuration === "number" && Number.isFinite(rawDuration)
        ? Math.round(rawDuration)
        : VIDEO_DEFAULT_DURATION_S;
    if (duration < VIDEO_MIN_DURATION_S || duration > VIDEO_MAX_DURATION_S) {
      return NextResponse.json(
        {
          error: `duration_s must be between ${VIDEO_MIN_DURATION_S} and ${VIDEO_MAX_DURATION_S} seconds`,
        },
        { status: 400 }
      );
    }
    videoDurationSeconds = duration;

    const ratio = body.aspect_ratio;
    if (ratio && !VALID_VIDEO_RATIOS.includes(ratio as VideoAspectRatio)) {
      return NextResponse.json(
        {
          error: `aspect_ratio for video must be one of ${VALID_VIDEO_RATIOS.join(", ")}`,
        },
        { status: 400 }
      );
    }
    videoAspectRatio = (ratio as VideoAspectRatio | undefined) ?? "16:9";

    const videoQuota = await checkVideoQuota(auth.id, videoDurationSeconds);
    if (!videoQuota.tierAllowed) {
      // Launch tier — video not included. 402 signals "pay to unlock".
      return NextResponse.json(
        {
          error: "Video generation is available on Growth and Scale plans",
          code: "tier_upgrade_required",
          kind: "video",
          tier: videoQuota.tier,
          upgrade_url: "/dashboard/pricing",
        },
        { status: 402 }
      );
    }
    if (!videoQuota.allowed) {
      return NextResponse.json(
        {
          error: "Daily video generation limit reached",
          code: "quota_exceeded",
          kind: "video",
          used_seconds: videoQuota.used_seconds,
          limit_seconds: videoQuota.limit_seconds,
          tier: videoQuota.tier,
          upgrade_url: "/dashboard/pricing",
        },
        { status: 429 }
      );
    }
  } else {
    // image
    const ratio = body.aspect_ratio;
    if (ratio && !VALID_RATIOS.includes(ratio as AspectRatio)) {
      return NextResponse.json(
        { error: `aspect_ratio must be one of ${VALID_RATIOS.join(", ")}` },
        { status: 400 }
      );
    }
    imageAspectRatio = ratio as AspectRatio | undefined;

    const imgQuota = await checkMediaQuota(auth.id);
    if (!imgQuota.allowed) {
      return NextResponse.json(
        {
          error: "Daily media generation limit reached",
          code: "quota_exceeded",
          kind: "image",
          used: imgQuota.used,
          limit: imgQuota.limit,
          tier: imgQuota.tier,
          upgrade_url: "/dashboard/pricing",
        },
        { status: 429 }
      );
    }
  }

  const supabase = createServiceClient();
  const runId = typeof body.run_id === "string" ? body.run_id : null;
  const approvalId =
    typeof body.approval_id === "string" ? body.approval_id : null;

  // ── 1. Insert pending row (gives us asset_id for storage path). ────────────
  const defaultModel =
    kind === "video"
      ? "fal-ai/kling-video/v2/pro/text-to-video"
      : "fal-ai/flux/schnell";

  const { data: pending, error: insertErr } = await supabase
    .from("media_assets")
    .insert({
      user_id: auth.id,
      run_id: runId,
      approval_id: approvalId,
      kind,
      status: "pending",
      prompt: cleanPrompt,
      model: defaultModel,
      vendor: "fal.ai",
      metadata: {
        aspect_ratio:
          kind === "video" ? videoAspectRatio : imageAspectRatio ?? "1:1",
        ...(kind === "video" ? { duration_s: videoDurationSeconds } : {}),
      },
    })
    .select("*")
    .single();

  if (insertErr || !pending) {
    console.error("[media/generate] insert failed:", insertErr);
    return NextResponse.json(
      { error: "Failed to create media asset row" },
      { status: 500 }
    );
  }

  const assetId = pending.id as string;

  // Transition pending → generating for observability.
  await supabase
    .from("media_assets")
    .update({ status: "generating" })
    .eq("id", assetId);

  // ── 2. Call fal.ai + upload + update row. ──────────────────────────────────
  try {
    if (kind === "video") {
      const gen = await generateVideo({
        prompt: cleanPrompt,
        duration_s: videoDurationSeconds,
        aspect_ratio: videoAspectRatio,
      });

      const stored = await downloadAndStore({
        userId: auth.id,
        assetId,
        sourceUrl: gen.url,
        mimeType: gen.mime_type,
      });

      const { data: updated, error: updErr } = await supabase
        .from("media_assets")
        .update({
          status: "ready",
          storage_path: stored.storage_path,
          signed_url: stored.signed_url,
          signed_url_expires_at: stored.signed_url_expires_at.toISOString(),
          width: gen.width,
          height: gen.height,
          duration_ms: gen.duration_s * 1000,
          cost_usd: gen.cost_usd,
          fal_request_id: gen.request_id ?? null,
          completed_at: new Date().toISOString(),
          model: gen.model,
        })
        .eq("id", assetId)
        .select("*")
        .single();

      if (updErr || !updated) {
        throw new MediaGenerationError(
          "db_update_failed",
          `Failed to update media_assets row: ${updErr?.message ?? "unknown"}`
        );
      }

      await supabase.from("usage_events").insert({
        user_id: auth.id,
        run_id: runId,
        category: "media_generation",
        model: gen.model,
        units: gen.duration_s,
        cost_usd: gen.cost_usd,
        meta: {
          kind: "video",
          asset_id: assetId,
          vendor: "fal.ai",
          duration_s: gen.duration_s,
          aspect_ratio: videoAspectRatio,
        },
      });

      // Refresh video quota for client display.
      const postQuota = await checkVideoQuota(auth.id, 0);
      return NextResponse.json(
        {
          asset: updated as unknown as MediaAsset,
          quota: {
            kind: "video",
            used_seconds: postQuota.used_seconds,
            limit_seconds: postQuota.limit_seconds,
            tier: postQuota.tier,
          },
        },
        { status: 201 }
      );
    }

    // image
    const gen = await generateImage({
      prompt: cleanPrompt,
      aspect_ratio: imageAspectRatio,
    });

    const stored = await downloadAndStore({
      userId: auth.id,
      assetId,
      sourceUrl: gen.url,
      mimeType: gen.mime_type,
    });

    const { data: updated, error: updErr } = await supabase
      .from("media_assets")
      .update({
        status: "ready",
        storage_path: stored.storage_path,
        signed_url: stored.signed_url,
        signed_url_expires_at: stored.signed_url_expires_at.toISOString(),
        width: gen.width,
        height: gen.height,
        cost_usd: gen.cost_usd,
        fal_request_id: gen.request_id ?? null,
        completed_at: new Date().toISOString(),
        model: gen.model,
      })
      .eq("id", assetId)
      .select("*")
      .single();

    if (updErr || !updated) {
      throw new MediaGenerationError(
        "db_update_failed",
        `Failed to update media_assets row: ${updErr?.message ?? "unknown"}`
      );
    }

    await supabase.from("usage_events").insert({
      user_id: auth.id,
      run_id: runId,
      category: "media_generation",
      model: gen.model,
      units: 1,
      cost_usd: gen.cost_usd,
      meta: {
        kind: "image",
        asset_id: assetId,
        vendor: "fal.ai",
        width: gen.width,
        height: gen.height,
      },
    });

    const postQuota = await checkMediaQuota(auth.id);
    return NextResponse.json(
      {
        asset: updated as unknown as MediaAsset,
        quota: {
          used: postQuota.used,
          limit: postQuota.limit,
          tier: postQuota.tier,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Media generation failed";
    const code =
      err instanceof MediaGenerationError ? err.code : "vendor_error";

    // Mark the row failed + record the attempt in usage_events (cost=0).
    await supabase
      .from("media_assets")
      .update({
        status: "failed",
        error_message: message,
        completed_at: new Date().toISOString(),
      })
      .eq("id", assetId);

    await supabase.from("usage_events").insert({
      user_id: auth.id,
      run_id: runId,
      category: "media_generation",
      model: defaultModel,
      units: 0,
      cost_usd: 0,
      meta: { kind, asset_id: assetId, vendor: "fal.ai", failed: true, code },
    });

    const status = code === "not_implemented" ? 501 : 502;
    return NextResponse.json({ error: message, code, asset_id: assetId }, { status });
  }
}
