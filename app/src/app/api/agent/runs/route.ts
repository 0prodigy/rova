/**
 * GET /api/agent/runs — list recent runs for the authenticated user.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("agent_runs")
    .select(
      `id, goal_id, goal_type, status, tick,
       total_cost_usd, total_tokens,
       started_at, updated_at, finished_at, error_message`
    )
    .eq("user_id", auth.id)
    .order("started_at", { ascending: false })
    .limit(20);

  if (error) {
    console.error("[runs] DB error:", error.message);
    return NextResponse.json({ error: "Failed to fetch runs" }, { status: 500 });
  }

  // Shape compatibility: expose `ended_at`/`cost_usd`/`tokens_used` aliases
  // so existing UI components that used the earlier column names keep working.
  const runs = (data ?? []).map((r: any) => ({
    ...r,
    ended_at: r.finished_at,
    cost_usd: r.total_cost_usd,
    tokens_used: r.total_tokens,
    created_at: r.started_at,
  }));

  return NextResponse.json({ runs });
}
