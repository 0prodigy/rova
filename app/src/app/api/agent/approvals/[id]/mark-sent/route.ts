/**
 * POST /api/agent/approvals/[id]/mark-sent
 *
 * For deeplink action types (linkedin_connect_deeplink): the user has clicked
 * "Open in LinkedIn" and confirmed they acted manually. Mark status='sent' in
 * DB and emit the approval event so the run resumes.
 *
 * Body: { run_id: string }
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { id: queueId } = await params;

  let body: { run_id: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body.run_id) {
    return NextResponse.json({ error: "run_id is required" }, { status: 400 });
  }

  const supabase = createServiceClient();

  const { data: item, error } = await supabase
    .from("approval_queue")
    .select("id, run_id, user_id, status, action_type")
    .eq("id", queueId)
    .single();

  if (error || !item) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (item.user_id !== auth.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (!["pending", "approved"].includes(item.status)) {
    return NextResponse.json({ error: `Item already ${item.status}` }, { status: 409 });
  }

  // Update status to sent + record the manual send
  const { error: updateErr } = await supabase
    .from("approval_queue")
    .update({
      status: "sent",
      reviewed_at: new Date().toISOString(),
      platform_result: { sent_manually: true, confirmed_at: new Date().toISOString() },
    })
    .eq("id", queueId);

  if (updateErr) {
    console.error("[mark-sent] DB update failed:", updateErr.message);
    return NextResponse.json({ error: "DB update failed" }, { status: 500 });
  }

  // Emit approval event so the agent run can proceed
  const inngestEventKey = process.env.INNGEST_EVENT_KEY;
  if (!inngestEventKey) {
    console.error("[mark-sent] INNGEST_EVENT_KEY not configured");
    return NextResponse.json({ queue_id: queueId, status: "sent", inngest: false });
  }

  const inngestUrl = process.env.INNGEST_BASE_URL ?? "https://inn.gs/e";
  const eventPayload = {
    name: "rova/approval.decided",
    id: `${queueId}:sent-manually:${Date.now()}`,
    data: {
      queue_id: queueId,
      run_id: body.run_id,
      decision: "approved",
      decided_by: "user",
      reason: "sent_manually_via_deeplink",
    },
  };

  const inngestResp = await fetch(`${inngestUrl}/${inngestEventKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(eventPayload),
  });

  if (!inngestResp.ok) {
    console.error("[mark-sent] Inngest dispatch failed:", await inngestResp.text());
    return NextResponse.json({ queue_id: queueId, status: "sent", inngest: false });
  }

  return NextResponse.json({ queue_id: queueId, status: "sent", inngest: true });
}
