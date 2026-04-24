/**
 * POST /api/agent/approvals/[id]/reject
 *
 * Proxy route: marks an approval_queue item as rejected and emits
 * rova/approval.decided to the Inngest event stream.
 *
 * Payload matches ApprovalDecidedData in:
 *   rova-agent/src/rova_agent/workflows/state.py
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

interface RejectBody {
  run_id?: string | null;
  reason?: string;
  decided_by?: "user" | "auto";
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { id: queueId } = await params;
  const body: RejectBody = await request.json().catch(() => ({}));

  // Verify ownership
  const supabase = createServiceClient();
  const { data: queueItem, error } = await supabase
    .from("approval_queue")
    .select("id, run_id, user_id, status")
    .eq("id", queueId)
    .single();

  if (error || !queueItem) {
    return NextResponse.json({ error: "Queue item not found" }, { status: 404 });
  }

  if (queueItem.user_id !== auth.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (queueItem.status !== "pending") {
    return NextResponse.json(
      { error: `Queue item already ${queueItem.status}` },
      { status: 409 }
    );
  }

  const runId = body.run_id ?? queueItem.run_id ?? null;

  // Mark as rejected in DB
  const { error: updateErr } = await supabase
    .from("approval_queue")
    .update({
      status: "rejected",
      reviewed_at: new Date().toISOString(),
      reviewer_note: body.reason ?? null,
    })
    .eq("id", queueId);

  if (updateErr) {
    console.error("[approvals/reject] DB update failed:", updateErr.message);
    return NextResponse.json({ error: "DB update failed" }, { status: 500 });
  }

  // ── Null-run branch: compose-originated rejection. No Inngest dispatch needed.
  if (!runId) {
    return NextResponse.json({
      queue_id: queueId,
      run_id: null,
      decision: "rejected",
      reason: body.reason ?? null,
      dispatched: false,
    });
  }

  // ── Agent-run branch: emit rova/approval.decided to Inngest ─────────────────
  const inngestEventKey = process.env.INNGEST_EVENT_KEY;
  if (!inngestEventKey) {
    return NextResponse.json(
      { error: "INNGEST_EVENT_KEY not configured" },
      { status: 500 }
    );
  }

  const eventPayload = {
    name: "rova/approval.decided",
    id: `${queueId}:rejected:${Date.now()}`,
    data: {
      queue_id: queueId,
      run_id: runId,
      decision: "rejected",
      decided_by: body.decided_by ?? "user",
      reason: body.reason ?? null,
    },
  };

  const inngestUrl =
    process.env.INNGEST_BASE_URL ?? "https://inn.gs/e";
  const resp = await fetch(`${inngestUrl}/${inngestEventKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(eventPayload),
  });

  if (!resp.ok) {
    const text = await resp.text();
    console.error("[approvals/reject] Inngest send failed:", text);
    return NextResponse.json(
      { error: "Failed to dispatch rejection event" },
      { status: 502 }
    );
  }

  return NextResponse.json({
    queue_id: queueId,
    run_id: runId,
    decision: "rejected",
    reason: body.reason ?? null,
    dispatched: true,
  });
}
