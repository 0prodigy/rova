/**
 * POST /api/runs/[id]/pause
 *
 * Operator-initiated pause of a non-terminal, non-paused run. Per design v1
 * §4.5: writes operator_alerts audit row, emits rova/run.pause.requested,
 * returns 202. The rova-agent handler writes paused_at + flips status to
 * 'paused' (sentinel respected by the heartbeat).
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Cannot pause terminal runs or already-paused runs.
const NON_PAUSABLE_STATES = ["done", "failed", "cancelled", "paused"] as const;

interface Body {
  reason?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { id: runId } = await params;
  if (!UUID_RE.test(runId)) {
    return NextResponse.json({ error: "Invalid run id" }, { status: 400 });
  }

  const body: Body = await request.json().catch(() => ({}));
  const reason = body.reason?.trim() || `manual_pause_by_${auth.id}`;

  const supabase = createServiceClient();

  const { data: run, error: fetchErr } = await supabase
    .from("agent_runs")
    .select("id, user_id, status")
    .eq("id", runId)
    .eq("user_id", auth.id)
    .single();

  if (fetchErr || !run) {
    if (fetchErr && fetchErr.code !== "PGRST116") {
      console.error("[runs/pause] DB fetch error:", fetchErr.message);
      return NextResponse.json({ error: "Failed to fetch run" }, { status: 500 });
    }
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if (NON_PAUSABLE_STATES.includes(run.status)) {
    return NextResponse.json(
      { error: "illegal_state", status: run.status },
      { status: 409 }
    );
  }

  const { error: alertErr } = await supabase.from("operator_alerts").insert({
    user_id: auth.id,
    product: "platform",
    alert_kind: "manual_pause",
    severity: "info",
    subject_table: "agent_runs",
    subject_id: runId,
    message: "Manual pause requested by user",
    details: { run_id: runId, user_id: auth.id, reason },
  });

  if (alertErr && alertErr.code !== "23505") {
    console.error("[runs/pause] operator_alerts insert failed:", alertErr.message);
    return NextResponse.json({ error: "Failed to record alert" }, { status: 500 });
  }

  const inngestEventKey = process.env.INNGEST_EVENT_KEY;
  if (!inngestEventKey) {
    console.warn("[runs/pause] INNGEST_EVENT_KEY not configured; alert recorded only");
    return NextResponse.json({ status: "requested", run_id: runId }, { status: 202 });
  }

  const inngestUrl = process.env.INNGEST_BASE_URL ?? "https://inn.gs/e";
  try {
    const resp = await fetch(`${inngestUrl}/${inngestEventKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "rova/run.pause.requested",
        id: `${runId}:pause:${Date.now()}`,
        data: { run_id: runId, user_id: auth.id, reason },
      }),
    });
    if (!resp.ok) {
      console.error("[runs/pause] Inngest dispatch failed:", await resp.text());
    }
  } catch (e) {
    console.error("[runs/pause] Inngest send error:", e instanceof Error ? e.message : e);
  }

  return NextResponse.json({ status: "requested", run_id: runId }, { status: 202 });
}
