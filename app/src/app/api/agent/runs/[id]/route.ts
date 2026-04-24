/**
 * GET /api/agent/runs/[id]
 *
 * Fetch a single agent run with embedded observation count.
 * Uses Next.js 16 async params pattern.
 *
 * Returns: { run: { ...run, observation_count: number } }
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { id } = await params;

  const supabase = createServiceClient();

  // Fetch the run
  const { data: row, error: runError } = await supabase
    .from("agent_runs")
    .select(
      `id, goal_id, goal_type, status, tick, state,
       total_cost_usd, total_tokens,
       started_at, updated_at, finished_at, error_message`
    )
    .eq("id", id)
    .eq("user_id", auth.id)
    .single();

  if (runError) {
    if (runError.code === "PGRST116") {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }
    console.error("[runs/[id]] DB error:", runError.message);
    return NextResponse.json({ error: "Failed to fetch run" }, { status: 500 });
  }

  const { count, error: countError } = await supabase
    .from("agent_observations")
    .select("id", { count: "exact", head: true })
    .eq("run_id", id)
    .eq("user_id", auth.id);

  const observation_count = countError ? 0 : (count ?? 0);

  const run = {
    ...row,
    ended_at: row.finished_at,
    cost_usd: row.total_cost_usd,
    tokens_used: row.total_tokens,
    created_at: row.started_at,
    observation_count,
  };

  return NextResponse.json({ run });
}
