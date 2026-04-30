import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/agent/directives
 *
 * Post a mid-run instruction for the agent. The instruction is appended to
 * `goals.directives_pending` and consumed by the agent on the next tick.
 *
 * Body:
 *   goal_id   - UUID of the active goal row.
 *   directive - Instruction string (max 500 chars).
 *
 * The agent reads directives_pending at the start of every tick (ingest_directives
 * stage), appends them to AgentState.directives, and clears the column so they
 * are not reprocessed.
 */
export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { goal_id?: string; directive?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { goal_id, directive } = body;

  if (!goal_id || typeof goal_id !== "string") {
    return NextResponse.json({ error: "goal_id is required" }, { status: 400 });
  }
  if (!directive || typeof directive !== "string") {
    return NextResponse.json({ error: "directive is required" }, { status: 400 });
  }
  const trimmed = directive.trim().slice(0, 500);
  if (!trimmed) {
    return NextResponse.json({ error: "directive must not be empty" }, { status: 400 });
  }

  const supabase = createServiceClient();

  // Verify the goal belongs to the user and is active
  const { data: goalRow, error: goalFetchErr } = await supabase
    .from("goals")
    .select("id, status, directives_pending")
    .eq("id", goal_id)
    .eq("user_id", user.id)
    .single();

  if (goalFetchErr || !goalRow) {
    return NextResponse.json({ error: "Goal not found" }, { status: 404 });
  }
  // goals.status enum is pending|active|complete|failed|cancelled (per the
  // 001 baseline migration). The previous check included "paused" and
  // "awaiting_human" — those are agent_run_status values, never goals.status,
  // so they were dead branches. Directives only make sense while the goal is
  // active; complete/failed/cancelled are terminal and pending is pre-launch.
  if (goalRow.status !== "active") {
    return NextResponse.json(
      { error: `Goal is not active (status: ${goalRow.status})` },
      { status: 409 }
    );
  }

  // Append directive to the array
  const existing: string[] = Array.isArray(goalRow.directives_pending)
    ? goalRow.directives_pending
    : [];
  const updated = [...existing, trimmed];

  const { error: updateErr } = await supabase
    .from("goals")
    .update({
      directives_pending: updated,
      updated_at: new Date().toISOString(),
    })
    .eq("id", goal_id)
    .eq("user_id", user.id);

  if (updateErr) {
    console.error("[agent/directives] update failed", updateErr);
    return NextResponse.json(
      { error: `Failed to save directive: ${updateErr.message}` },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    goal_id,
    directive: trimmed,
    total_pending: updated.length,
  });
}

/**
 * GET /api/agent/directives?goal_id=<uuid>
 *
 * Return the current list of pending directives for a goal.
 * Useful for the UI to show "your instructions are queued".
 */
export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { searchParams } = new URL(request.url);
  const goal_id = searchParams.get("goal_id");

  if (!goal_id) {
    return NextResponse.json({ error: "goal_id query param is required" }, { status: 400 });
  }

  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("goals")
    .select("directives_pending, status_summary")
    .eq("id", goal_id)
    .eq("user_id", user.id)
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Goal not found" }, { status: 404 });
  }

  return NextResponse.json({
    goal_id,
    directives_pending: data.directives_pending ?? [],
    status_summary: data.status_summary ?? "",
  });
}
