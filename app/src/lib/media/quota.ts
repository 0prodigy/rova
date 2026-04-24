/**
 * Per-user daily media generation quota.
 *
 * Ticket: T-W5-03a / T-W5-03b.
 * Enforced at `/api/media/generate` (server-side — not just UI).
 *
 * Two independent counters:
 *  - Images (kind='image'): counted by row — `mediaPerDay`.
 *  - Video  (kind='video'): counted by total `duration_ms/1000` — `videoMinutesPerDay`.
 *
 * Video is kept separate because a single 10s Kling 3 Pro clip (~$2.24) is
 * ~70× the cost of an image — one video could eat the whole image budget.
 *
 * Failed / deleted rows don't count (status IN ('ready','generating') only).
 */

import { createServiceClient } from "@/lib/supabase";
import { PRICING_TIERS, type PlanId } from "@/lib/pricing";
import type { MediaKind } from "./types";

function startOfTodayUtcIso(): string {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString();
}

/**
 * Count image generations made by `userId` since start-of-day UTC.
 * Filter by kind='image' so video rows don't burn the image cap (and vice versa).
 */
export async function mediaUsedToday(userId: string): Promise<number> {
  const supabase = createServiceClient();
  const { count, error } = await supabase
    .from("media_assets")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("kind", "image")
    .gte("created_at", startOfTodayUtcIso())
    .in("status", ["ready", "generating"]);

  if (error) {
    console.error("[media/quota] image count failed:", error.message);
    return 0;
  }
  return count ?? 0;
}

/**
 * Sum of video duration_ms / 1000 today (seconds). Used against
 * `videoMinutesPerDay * 60`.
 */
export async function videoSecondsUsedToday(userId: string): Promise<number> {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("media_assets")
    .select("duration_ms")
    .eq("user_id", userId)
    .eq("kind", "video")
    .gte("created_at", startOfTodayUtcIso())
    .in("status", ["ready", "generating"]);

  if (error) {
    console.error("[media/quota] video sum failed:", error.message);
    return 0;
  }
  const totalMs = (data ?? []).reduce(
    (acc, row: { duration_ms: number | null }) => acc + (row.duration_ms ?? 0),
    0
  );
  return Math.round(totalMs / 1000);
}

/**
 * Resolve the tier for a given user — reads `profiles.subscription_tier`.
 * Returns null if no profile row; caller decides fallback (we treat null as
 * "launch" tier for quota purposes during the 7-day trial).
 */
export async function getUserPlanId(userId: string): Promise<PlanId> {
  const supabase = createServiceClient();
  const { data } = await supabase
    .from("profiles")
    .select("subscription_tier")
    .eq("id", userId)
    .maybeSingle();
  const tier = (data?.subscription_tier as PlanId | undefined) ?? "launch";
  if (tier === "launch" || tier === "growth" || tier === "scale") return tier;
  return "launch";
}

export interface QuotaCheck {
  allowed: boolean;
  used: number;
  limit: number;
  tier: PlanId;
}

/**
 * Convenience: check if user may generate one more image today.
 * (Video uses `checkVideoQuota` — different units, different tier field.)
 */
export async function checkMediaQuota(userId: string): Promise<QuotaCheck> {
  const tier = await getUserPlanId(userId);
  const limit = PRICING_TIERS[tier].limits.mediaPerDay;
  const used = await mediaUsedToday(userId);
  return {
    allowed: used < limit,
    used,
    limit,
    tier,
  };
}

export interface VideoQuotaCheck {
  /** True if the tier supports video at all (videoMinutesPerDay > 0). */
  tierAllowed: boolean;
  /** True if another video of the requested duration fits under today's cap. */
  allowed: boolean;
  used_seconds: number;
  limit_seconds: number;
  tier: PlanId;
}

/**
 * Decide whether `userId` may submit a video of `requestedDurationSeconds`.
 *
 * Two rejection surfaces:
 *   - tierAllowed=false  → tier has 0 minutes/day (Launch). Route returns 402
 *                          Payment Required with an upgrade URL.
 *   - allowed=false       → tier supports video but today's budget is spent.
 *                           Route returns 429 with used/limit for the UI.
 */
export async function checkVideoQuota(
  userId: string,
  requestedDurationSeconds: number
): Promise<VideoQuotaCheck> {
  const tier = await getUserPlanId(userId);
  const limitMinutes = PRICING_TIERS[tier].limits.videoMinutesPerDay;
  const limit_seconds = limitMinutes * 60;
  const tierAllowed = limit_seconds > 0;

  if (!tierAllowed) {
    return {
      tierAllowed: false,
      allowed: false,
      used_seconds: 0,
      limit_seconds: 0,
      tier,
    };
  }

  const used_seconds = await videoSecondsUsedToday(userId);
  const willFit = used_seconds + Math.max(0, Math.ceil(requestedDurationSeconds)) <= limit_seconds;
  return {
    tierAllowed: true,
    allowed: willFit,
    used_seconds,
    limit_seconds,
    tier,
  };
}

/** Narrow dispatch helper used by the /api/media/quota route. */
export async function summariseKindQuota(
  userId: string,
  kind: MediaKind
): Promise<{ kind: MediaKind; used: number; limit: number; tier: PlanId; allowed: boolean }> {
  if (kind === "video") {
    const q = await checkVideoQuota(userId, 0);
    return {
      kind,
      used: q.used_seconds,
      limit: q.limit_seconds,
      tier: q.tier,
      allowed: q.tierAllowed && q.allowed,
    };
  }
  const q = await checkMediaQuota(userId);
  return { kind, used: q.used, limit: q.limit, tier: q.tier, allowed: q.allowed };
}
