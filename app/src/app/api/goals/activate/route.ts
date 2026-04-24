/* eslint-disable */
// @ts-nocheck
import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "crypto";
import { getAuthUser } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { createAgentRun } from "@/lib/rova-agent-client";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/goals/activate
 *
 * Accepts EITHER:
 *   { goal_id }  — activate an existing goal row
 *   { goal_type, platform, description }  — create + activate a new goal
 *
 * Steps:
 *   1. Load or create the goal row
 *   2. Check for existing active run (idempotent)
 *   3. Insert agent_runs row
 *   4. Dispatch to Python agent service (POST /runs) if available
 *   5. Also emit Inngest event as backup
 */
export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  try {
    const body = await request.json().catch(() => ({}));
    const supabase = createServiceClient();

    let goalRow: any;

    // ── 1. Load existing goal or create new one ──
    if (body.goal_id) {
      // Activate an existing goal
      const { data, error } = await supabase
        .from("goals")
        .select("*")
        .eq("id", body.goal_id)
        .eq("user_id", user.id)
        .single();
      if (error || !data) {
        return NextResponse.json({ ok: false, error: "Goal not found" }, { status: 404 });
      }
      goalRow = data;
      // Mark it active
      await supabase.from("goals").update({ status: "active", is_active: true }).eq("id", goalRow.id);
    } else {
      // Create new goal inline
      const goalType = body.goal_type || "user_defined";
      const description = body.description || body.target_description || `${goalType} goal`;
      const platform = body.platform || "instagram";
      const { data, error } = await supabase.from("goals").insert({
        user_id: user.id,
        goal_type: goalType,
        target_description: description,
        platform,
        platforms: body.platforms || [platform],
        target_value: body.target_value || null,
        target_timeframe: body.target_timeframe || "30 days",
        custom_title: body.custom_title || null,
        metric_name: body.metric_name || null,
        status: "active",
        is_active: true,
      }).select("*").single();
      if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
      goalRow = data;
    }

    // ── 2. Check for existing active run ──
    const { data: existingRun } = await supabase
      .from("agent_runs")
      .select("id")
      .eq("user_id", user.id)
      .eq("goal_id", goalRow.id)
      .in("status", ["running", "waiting_approval"])
      .limit(1)
      .maybeSingle();

    if (existingRun) {
      return NextResponse.json({
        ok: true, goal_id: goalRow.id, run_id: existingRun.id,
        already_running: true,
      });
    }

    // ── 3. Insert agent_runs row ──
    const run_id = randomUUID();
    const goalDescription = goalRow.target_description || goalRow.custom_title || goalRow.goal_type;
    const platforms = goalRow.platforms?.length ? goalRow.platforms : (goalRow.platform ? [goalRow.platform] : ["instagram"]);

    const agentState = {
      run_id,
      user_id: user.id,
      goal: goalRow.goal_type,
      goal_description: goalDescription,
      custom_title: goalRow.custom_title || null,
      platforms,
      target_value: goalRow.target_value || null,
      target_timeframe: goalRow.target_timeframe || "30 days",
      metric_name: goalRow.metric_name || null,
      params: body.params || {},
      status: "running",
      tick: 0,
      directives: [],
      status_summary: "",
      generated_posts: [],
      pending_questions: [],
    };

    const { error: runErr } = await supabase.from("agent_runs").insert({
      id: run_id,
      user_id: user.id,
      goal_id: goalRow.id,
      goal_type: goalRow.goal_type,
      goal: goalRow.goal_type,
      platform: platforms[0],
      status: "running",
      state: agentState,
      state_json: JSON.stringify(agentState),
      started_at: new Date().toISOString(),
    });

    if (runErr) {
      return NextResponse.json({ ok: true, goal_id: goalRow.id, agent_live: false, error: runErr.message });
    }

    // ── 4. Dispatch to Python agent service ──
    let agentDispatched = false;
    try {
      await createAgentRun({
        run_id,
        user_id: user.id,
        goal: goalRow.goal_type,
        goal_description: goalDescription,
        platforms,
        target_value: goalRow.target_value,
        target_timeframe: goalRow.target_timeframe,
        params: agentState,
      });
      agentDispatched = true;
    } catch (e) {
      console.warn("[activate] Agent service not reachable:", e instanceof Error ? e.message : e);
    }

    // ── 5. Also emit Inngest event as backup ──
    const inngestBase = process.env.INNGEST_BASE_URL ?? "http://localhost:8288";
    try {
      await fetch(`${inngestBase}/e/dev`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: "rova/goal.activated",
          id: `${run_id}:activated`,
          data: { run_id, user_id: user.id, goal: goalRow.goal_type, params: agentState },
        }),
      });
    } catch {}

    // Mark onboarding complete
    try { await supabase.from("profiles").update({ onboarding_complete: true }).eq("id", user.id); } catch {}

    return NextResponse.json({
      ok: true,
      goal_id: goalRow.id,
      run_id,
      goal_type: goalRow.goal_type,
      goal_description: goalDescription,
      agent_dispatched: agentDispatched,
    });
  } catch (err) {
    console.error("[goals/activate]", err);
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : "Internal error" }, { status: 500 });
  }
}
