/**
 * POST /api/runs/[id]/cancel
 *
 * Operator-initiated cancel of any non-terminal run. Per design v1 §4.5:
 * writes operator_alerts audit row, emits rova/run.cancel.requested,
 * returns 202. The rova-agent handler flips status to 'cancelled' and
 * writes finished_at.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Cannot cancel a run that's already terminal.
const TERMINAL_STATES = ["done", "failed", "cancelled"] as const;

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
  const reason = body.reason?.trim() || `manual_cancel_by_${auth.id}`;

  const supabase = createServiceClient();

  const { data: run, error: fetchErr } = await supabase
    .from("agent_runs")
    .select("id, user_id, status")
    .eq("id", runId)
    .eq("user_id", auth.id)
    .single();

  if (fetchErr || !run) {
    if (fetchErr && fetchErr.code !== "PGRST116") {
      console.error("[runs/cancel] DB fetch error:", fetchErr.message);
      return NextResponse.json({ error: "Failed to fetch run" }, { status: 500 });
    }
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if (TERMINAL_STATES.includes(run.status)) {
    return NextResponse.json(
      { error: "illegal_state", status: run.status },
      { status: 409 }
    );
  }

  // Cancel is terminal — the unique-on-(user_id,kind,subject) constraint is
  // a non-issue here (user can only successfully cancel a run once).
  const { error: alertErr } = await supabase.from("operator_alerts").insert({
    user_id: auth.id,
    product: "platform",
    alert_kind: "manual_cancel",
    severity: "info",
    subject_table: "agent_runs",
    subject_id: runId,
    message: "Manual cancel requested by user",
    details: { run_id: runId, user_id: auth.id, reason },
  });

  if (alertErr && alertErr.code !== "23505") {
    console.error("[runs/cancel] operator_alerts insert failed:", alertErr.message);
    return NextResponse.json({ error: "Failed to record alert" }, { status: 500 });
  }

  const inngestEventKey = process.env.INNGEST_EVENT_KEY;
  if (!inngestEventKey) {
    console.warn("[runs/cancel] INNGEST_EVENT_KEY not configured; alert recorded only");
    return NextResponse.json({ status: "requested", run_id: runId }, { status: 202 });
  }

  const inngestUrl = process.env.INNGEST_BASE_URL ?? "https://inn.gs/e";
  try {
    const resp = await fetch(`${inngestUrl}/${inngestEventKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "rova/run.cancel.requested",
        id: `${runId}:cancel:${Date.now()}`,
        data: { run_id: runId, user_id: auth.id, reason },
      }),
    });
    if (!resp.ok) {
      console.error("[runs/cancel] Inngest dispatch failed:", await resp.text());
    }
  } catch (e) {
    console.error("[runs/cancel] Inngest send error:", e instanceof Error ? e.message : e);
  }

  return NextResponse.json({ status: "requested", run_id: runId }, { status: 202 });
}
