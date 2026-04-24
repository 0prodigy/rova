/**
 * POST /api/agent/approvals/[id]/approve
 *
 * Proxy route: marks an approval_queue item as approved and emits
 * rova/approval.decided to the Inngest event stream.
 *
 * Payload sent to Inngest matches ApprovalDecidedData in:
 *   rova-agent/src/rova_agent/workflows/state.py
 *
 * Auth: Supabase session required (getAuthUser). The queue item's user_id
 * must match the authenticated user.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

interface ApproveBody {
  run_id?: string | null;
  decided_by?: "user" | "auto";
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { id: queueId } = await params;
  const body: ApproveBody = await request.json().catch(() => ({}));

  // Verify ownership via Supabase
  const supabase = createServiceClient();
  const { data: queueItem, error } = await supabase
    .from("approval_queue")
    .select("id, run_id, user_id, status, action_type, draft_content, platform")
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

  // Resolve run_id: body overrides, else fall back to the row's own run_id.
  const runId = body.run_id ?? queueItem.run_id ?? null;

  // Mark as approved in DB
  const { error: updateErr } = await supabase
    .from("approval_queue")
    .update({ status: "approved", reviewed_at: new Date().toISOString() })
    .eq("id", queueId);

  if (updateErr) {
    console.error("[approvals/approve] DB update failed:", updateErr.message);
    return NextResponse.json({ error: "DB update failed" }, { status: 500 });
  }

  // ── Null-run branch: compose-originated approvals (no agent loop to resume) ──
  // Persist a `posts` row in status=approved so the publish pipeline can pick it up.
  // Keeps `posts` as the persistence-of-record for published content.
  if (!runId) {
    try {
      await supabase.from("posts").insert({
        user_id: auth.id,
        platform: queueItem.platform,
        content: queueItem.draft_content,
        status: "approved",
        source: "user_draft",
      });
    } catch (postErr) {
      console.warn("[approvals/approve] posts insert failed:", postErr);
      // Non-fatal: approval is recorded; user can retry publish from queue.
    }
    return NextResponse.json({
      queue_id: queueId,
      run_id: null,
      decision: "approved",
      dispatched: false,
      persisted_to_posts: true,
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
    id: `${queueId}:approved:${Date.now()}`,
    data: {
      queue_id: queueId,
      run_id: runId,
      decision: "approved",
      decided_by: body.decided_by ?? "user",
      reason: null,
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
    console.error("[approvals/approve] Inngest send failed:", text);
    return NextResponse.json(
      { error: "Failed to dispatch approval event" },
      { status: 502 }
    );
  }

  return NextResponse.json({
    queue_id: queueId,
    run_id: runId,
    decision: "approved",
    dispatched: true,
  });
}
