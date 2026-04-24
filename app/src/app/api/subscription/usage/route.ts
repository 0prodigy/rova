/**
 * GET /api/subscription/usage
 *
 * Returns the current user's usage for this billing period,
 * compared against their tier limits.
 *
 * Usage is read from usage_events populated by the rova-agent cost middleware.
 * Tier limits are sourced from lib/pricing.ts (PRICING_TIERS).
 *
 * Response shape:
 * {
 *   tier: "launch" | "growth" | "scale" | null,
 *   periodStart: ISO string,
 *   periodEnd: ISO string,
 *   usage: {
 *     aiGenerations: { used: number, limit: number | null },
 *     actionsToday: { used: number, limit: number | null },
 *     accounts: { used: number, limit: number | null },
 *     activeGoals: { used: number, limit: number | null },
 *   }
 * }
 */

import { NextRequest } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { PRICING_TIERS, type PlanId } from "@/lib/pricing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const db = createServiceClient();

    // ── 1. Get active subscription + tier ──────────────────────────────────────
    const { data: sub } = await db
      .from("subscriptions")
      .select("tier, current_period_start, current_period_end, status")
      .eq("user_id", user.id)
      .in("status", ["active", "trialing"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const tier: PlanId | null = (sub?.tier as PlanId) ?? null;
    const limits = tier ? PRICING_TIERS[tier].limits : null;

    const periodStart = sub?.current_period_start
      ? new Date(sub.current_period_start)
      : startOfMonth();
    const periodEnd = sub?.current_period_end
      ? new Date(sub.current_period_end)
      : endOfMonth();

    // ── 2. AI generations this period ─────────────────────────────────────────
    const { count: aiUsed } = await db
      .from("usage_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .in("category", ["llm_prompt", "llm_completion"])
      .gte("occurred_at", periodStart.toISOString())
      .lte("occurred_at", periodEnd.toISOString());

    // ── 3. Agent actions today ─────────────────────────────────────────────────
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);
    const { count: actionsToday } = await db
      .from("usage_events")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("category", "zernio_call")
      .gte("occurred_at", todayStart.toISOString());

    // ── 4. Connected accounts ──────────────────────────────────────────────────
    const { count: accountsUsed } = await db
      .from("social_accounts")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id);

    // ── 5. Active goals ────────────────────────────────────────────────────────
    const { count: activeGoals } = await db
      .from("goals")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id)
      .eq("is_active", true);

    return Response.json({
      tier,
      periodStart: periodStart.toISOString(),
      periodEnd: periodEnd.toISOString(),
      usage: {
        aiGenerations: {
          used: aiUsed ?? 0,
          limit: limits?.aiPerMonth ?? null,
        },
        actionsToday: {
          used: actionsToday ?? 0,
          limit: limits?.actionsPerDay ?? null,
        },
        accounts: {
          used: accountsUsed ?? 0,
          limit: limits?.accounts ?? null,
        },
        activeGoals: {
          used: activeGoals ?? 0,
          limit: limits?.activeGoals ?? null,
        },
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to fetch usage";
    console.error("[subscription/usage]", err);
    return Response.json({ error: message }, { status: 500 });
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function startOfMonth(): Date {
  const d = new Date();
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfMonth(): Date {
  const d = new Date();
  d.setMonth(d.getMonth() + 1, 0); // last day of this month
  d.setHours(23, 59, 59, 999);
  return d;
}
