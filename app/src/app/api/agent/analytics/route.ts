/**
 * GET /api/agent/analytics
 *
 * Returns analytics KPIs for the authenticated user.
 *
 * KPIs sourced from agent_observations.outcome.metrics (jsonb):
 *   - saves: count of save events recorded in outcomes
 *   - dwell_s: average dwell time in seconds from outcomes
 *   - new_followers: sum of new_followers from outcomes
 *   - reach: sum of reach from outcomes
 *   - accuracy: running accuracy percentage (correct predictions / total)
 *
 * All other platform analytics KPIs return { unavailable_reason } until a
 * platform analytics provider is wired.
 *
 * Returns:
 *   {
 *     saves: number | { unavailable_reason: string },
 *     dwell_s: number | { unavailable_reason: string },
 *     new_followers: number | { unavailable_reason: string },
 *     reach: number | { unavailable_reason: string },
 *     accuracy: number | { unavailable_reason: string },
 *   }
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

const UNAVAILABLE = { unavailable_reason: "needs platform analytics provider" };

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const supabase = createServiceClient();

  // Pull recent observations; outcome is stored as jsonb on every row — we
  // filter client-side for rows that carry a `metrics` key (brief 10 schema
  // doesn't have a `kind` column — thought/action/outcome are all fields).
  const { data, error } = await supabase
    .from("agent_observations")
    .select("outcome, created_at")
    .eq("user_id", auth.id)
    .not("outcome", "is", null)
    .order("created_at", { ascending: false })
    .limit(500);

  if (error) {
    console.error("[analytics] DB error:", error.message);
    return NextResponse.json({ error: "Failed to fetch analytics" }, { status: 500 });
  }

  const rows = data ?? [];

  // Extract metrics from outcome jsonb — outcome may be a string or object
  let saves = 0;
  let dwellSum = 0;
  let dwellCount = 0;
  let newFollowers = 0;
  let reach = 0;
  let correct = 0;
  let predictions = 0;
  let hasMetrics = false;

  for (const row of rows) {
    let outcome: Record<string, unknown> | null = null;
    if (row.outcome && typeof row.outcome === "object") {
      outcome = row.outcome as Record<string, unknown>;
    } else if (row.outcome && typeof row.outcome === "string") {
      try {
        outcome = JSON.parse(row.outcome);
      } catch {
        // not parseable — skip
      }
    }

    if (!outcome) continue;
    const metrics = outcome.metrics as Record<string, unknown> | undefined;
    if (!metrics) continue;

    hasMetrics = true;

    if (typeof metrics.saves === "number") saves += metrics.saves;
    if (typeof metrics.dwell_s === "number") {
      dwellSum += metrics.dwell_s;
      dwellCount++;
    }
    if (typeof metrics.new_followers === "number") newFollowers += metrics.new_followers;
    if (typeof metrics.reach === "number") reach += metrics.reach;
    if (typeof metrics.prediction_correct === "boolean") {
      predictions++;
      if (metrics.prediction_correct) correct++;
    }
  }

  if (!hasMetrics) {
    // No sourced metrics at all — all unavailable
    return NextResponse.json({
      saves: UNAVAILABLE,
      dwell_s: UNAVAILABLE,
      new_followers: UNAVAILABLE,
      reach: UNAVAILABLE,
      accuracy: UNAVAILABLE,
    });
  }

  return NextResponse.json({
    saves,
    dwell_s: dwellCount > 0 ? Math.round((dwellSum / dwellCount) * 10) / 10 : UNAVAILABLE,
    new_followers: newFollowers,
    reach,
    accuracy:
      predictions > 0
        ? Math.round((correct / predictions) * 1000) / 10
        : UNAVAILABLE,
  });
}
