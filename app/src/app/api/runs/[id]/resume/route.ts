/**
 * POST /api/runs/[id]/resume
 *
 * Operator-initiated force-resume of a paused / blocked / awaiting_human run.
 * Per design v1 §4.5:
 *   1. Auth-scope to the caller (user-owned run only).
 *   2. State-validate against §4.2 (resume requires a non-terminal,
 *      non-running state).
 *   3. Write a durable audit row to operator_alerts.
 *   4. Emit rova/run.resume.requested to Inngest. The rova-agent handler
 *      mirrors _resume_after_card and re-enters the LangGraph at the saved
 *      checkpoint.
 *
 * Response is 202 (the agent advances asynchronously). The operator_alerts
 * row is the durable audit; if Inngest dispatch fails we log and still
 * return 202 (matches /api/agent/approvals/[id]/mark-sent).
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const RESUMABLE_STATES = ["paused", "blocked", "awaiting_human"] as const;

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
  const reason = body.reason?.trim() || `manual_resume_by_${auth.id}`;

  const supabase = createServiceClient();

  // Scope to caller (RLS pattern in this repo is explicit user_id filter,
  // see agent/runs/[id]/route.ts).
  const { data: run, error: fetchErr } = await supabase
    .from("agent_runs")
    .select("id, user_id, status")
    .eq("id", runId)
    .eq("user_id", auth.id)
    .single();

  if (fetchErr || !run) {
    if (fetchErr && fetchErr.code !== "PGRST116") {
      console.error("[runs/resume] DB fetch error:", fetchErr.message);
      return NextResponse.json({ error: "Failed to fetch run" }, { status: 500 });
    }
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if (!RESUMABLE_STATES.includes(run.status)) {
    return NextResponse.json(
      { error: "illegal_state", status: run.status },
      { status: 409 }
    );
  }

  // Audit row. The unique (user_id, alert_kind, subject_table, subject_id)
  // constraint means a second resume on the same run will collide; we
  // accept the first audit as durable and let subsequent ones be no-ops
  // (the Inngest event still fires every click).
  const { error: alertErr } = await supabase.from("operator_alerts").insert({
    user_id: auth.id,
    product: "platform",
    alert_kind: "manual_resume",
    severity: "info",
    subject_table: "agent_runs",
    subject_id: runId,
    message: "Manual resume requested by user",
    details: { run_id: runId, user_id: auth.id, reason },
  });

  if (alertErr && alertErr.code !== "23505") {
    console.error("[runs/resume] operator_alerts insert failed:", alertErr.message);
    return NextResponse.json({ error: "Failed to record alert" }, { status: 500 });
  }

  // Emit Inngest event.
  const inngestEventKey = process.env.INNGEST_EVENT_KEY;
  if (!inngestEventKey) {
    console.warn("[runs/resume] INNGEST_EVENT_KEY not configured; alert recorded only");
    return NextResponse.json({ status: "requested", run_id: runId }, { status: 202 });
  }

  const inngestUrl = process.env.INNGEST_BASE_URL ?? "https://inn.gs/e";
  try {
    const resp = await fetch(`${inngestUrl}/${inngestEventKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "rova/run.resume.requested",
        id: `${runId}:resume:${Date.now()}`,
        data: { run_id: runId, user_id: auth.id, reason },
      }),
    });
    if (!resp.ok) {
      console.error("[runs/resume] Inngest dispatch failed:", await resp.text());
    }
  } catch (e) {
    console.error("[runs/resume] Inngest send error:", e instanceof Error ? e.message : e);
  }

  return NextResponse.json({ status: "requested", run_id: runId }, { status: 202 });
}
