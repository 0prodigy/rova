/**
 * GET /api/agent/observations
 *
 * Returns recent thought/action/outcome rows for the authenticated user,
 * joined to their `agent_runs` for goal context.
 *
 * Query params:
 *   run_id  — filter by run UUID
 *   goal_id — filter by goal UUID (joined through agent_runs.goal_id)
 *   limit   — max rows (default 25, hard cap 200)
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { searchParams } = new URL(request.url);
  const runId = searchParams.get("run_id");
  const goalId = searchParams.get("goal_id");
  const limit = Math.min(parseInt(searchParams.get("limit") ?? "25", 10), 200);

  const supabase = createServiceClient();

  let query = supabase
    .from("agent_observations")
    .select(
      `id, run_id, step_id, node_id, tick, thought, action, outcome,
       cost_usd, tokens, otel_trace_id, langfuse_trace_id, created_at,
       agent_runs!inner ( id, goal_id, goal_type, status )`
    )
    .eq("user_id", auth.id)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (runId) query = query.eq("run_id", runId);
  if (goalId) query = query.eq("agent_runs.goal_id", goalId);

  const { data, error } = await query;

  if (error) {
    console.error("[observations] DB error:", error.message);
    return NextResponse.json({ error: "Failed to fetch observations" }, { status: 500 });
  }

  // Normalise shape for the UI: flatten joined run into top-level fields the
  // handoff `Dashboard` component expects. `kind` is derived: rows always
  // carry all three (thought/action/outcome) — the component shows whichever
  // slot the agent filled for this node.
  const observations = (data ?? []).map((row: any) => {
    const action = row.action ?? {};
    const outcome = row.outcome ?? {};
    const hasAction = action && Object.keys(action).length > 0;
    const hasOutcome = outcome && (outcome.ok !== undefined || Object.keys(outcome).length > 0);
    const kind = hasOutcome ? "outcome" : hasAction ? "action" : "thought";
    return {
      id: row.id,
      run_id: row.run_id,
      goal_id: row.agent_runs?.goal_id ?? null,
      goal_type: row.agent_runs?.goal_type ?? null,
      kind,
      node_id: row.node_id,
      tick: row.tick,
      thought: row.thought,
      action,
      outcome,
      cost_usd: row.cost_usd,
      tokens: row.tokens,
      created_at: row.created_at,
      confidence: null,
      platform: null,
    };
  });

  return NextResponse.json({ observations });
}
