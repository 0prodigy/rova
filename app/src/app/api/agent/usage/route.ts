/**
 * GET /api/agent/usage — last 30 days of usage_events aggregated per-day.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const supabase = createServiceClient();

  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();

  const { data, error } = await supabase
    .from("usage_events")
    .select("units, cost_usd, category, occurred_at")
    .eq("user_id", auth.id)
    .gte("occurred_at", since)
    .order("occurred_at", { ascending: true });

  if (error) {
    console.error("[usage] DB error:", error.message);
    return NextResponse.json({ error: "Failed to fetch usage" }, { status: 500 });
  }

  const rows = data ?? [];
  let totalTokens = 0;
  let totalUsd = 0;
  const byDayMap: Record<string, { tokens: number; usd: number }> = {};
  const byCatMap: Record<string, { tokens: number; usd: number }> = {};

  for (const row of rows) {
    // `units` = prompt tokens for LLM rows; other categories are e.g. search units.
    // Keep a tokens-ish roll-up for display.
    const tokens = typeof row.units === "number" ? row.units : 0;
    const usd = typeof row.cost_usd === "number" ? Number(row.cost_usd) : 0;
    totalTokens += tokens;
    totalUsd += usd;

    const day = (row.occurred_at as string).slice(0, 10);
    if (!byDayMap[day]) byDayMap[day] = { tokens: 0, usd: 0 };
    byDayMap[day].tokens += tokens;
    byDayMap[day].usd += usd;

    const cat = typeof row.category === "string" && row.category ? row.category : "other";
    if (!byCatMap[cat]) byCatMap[cat] = { tokens: 0, usd: 0 };
    byCatMap[cat].tokens += tokens;
    byCatMap[cat].usd += usd;
  }

  const by_day = Object.entries(byDayMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, agg]) => ({ date, ...agg }));

  const by_category = Object.entries(byCatMap)
    .sort(([, a], [, b]) => b.usd - a.usd)
    .map(([category, agg]) => ({
      category,
      tokens: agg.tokens,
      usd: Math.round(agg.usd * 10000) / 10000,
    }));

  return NextResponse.json({
    totals: { tokens: totalTokens, usd: Math.round(totalUsd * 10000) / 10000 },
    by_day,
    by_category,
  });
}
