/**
 * PATCH /api/agent/approvals/[id]/edit
 *
 * Edit the draft_content of a pending approval item, ingest a correction
 * into agent memory, then emit the approval event so the run resumes.
 *
 * Body: { new_payload: string, correction_note?: string }
 *
 * Steps:
 *  1. Verify ownership + status === 'pending'
 *  2. Write {before, after} edit_delta to action_payload.edit_delta
 *  3. POST /api/corrections (ingest memory)
 *  4. Update draft_content + status='approved' + reviewed_at in DB
 *  5. Emit rova/approval.decided to Inngest
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

interface EditBody {
  new_payload: string;
  correction_note?: string;
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { id: queueId } = await params;

  let body: EditBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const { new_payload, correction_note } = body;
  if (!new_payload || typeof new_payload !== "string") {
    return NextResponse.json({ error: "new_payload is required" }, { status: 400 });
  }

  const supabase = createServiceClient();

  // 1. Fetch + verify ownership
  const { data: item, error: fetchErr } = await supabase
    .from("approval_queue")
    .select("id, run_id, user_id, status, draft_content, action_payload")
    .eq("id", queueId)
    .single();

  if (fetchErr || !item) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (item.user_id !== auth.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  if (item.status !== "pending") {
    return NextResponse.json({ error: `Item already ${item.status}` }, { status: 409 });
  }

  const editDelta = { before: item.draft_content, after: new_payload };

  // 2. Update DB — write edited draft + delta + mark approved
  const updatedPayload = {
    ...(item.action_payload ?? {}),
    edit_delta: editDelta,
  };
  const { error: updateErr } = await supabase
    .from("approval_queue")
    .update({
      draft_content: new_payload,
      action_payload: updatedPayload,
      status: "approved",
      reviewed_at: new Date().toISOString(),
      reviewer_note: correction_note ?? null,
    })
    .eq("id", queueId);

  if (updateErr) {
    console.error("[edit] DB update failed:", updateErr.message);
    return NextResponse.json({ error: "DB update failed" }, { status: 500 });
  }

  // 3. Push correction to agent memory (best-effort — do not fail the whole request)
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  try {
    const corrResp = await fetch(`${appUrl}/api/corrections`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-user-id": auth.id,
      },
      body: JSON.stringify({
        approval_id: queueId,
        original_text: editDelta.before,
        corrected_text: editDelta.after,
        correction_kind: "edit",
        note: correction_note ?? null,
        run_id: item.run_id ?? null,
      }),
    });
    if (!corrResp.ok) {
      const t = await corrResp.text();
      console.warn("[edit] correction ingest non-OK:", corrResp.status, t);
    }
  } catch (e) {
    console.warn("[edit] correction ingest threw:", e);
  }

  // 4. Emit Inngest approval event
  const inngestEventKey = process.env.INNGEST_EVENT_KEY;
  if (!inngestEventKey) {
    // Log but don't block — DB is already updated
    console.error("[edit] INNGEST_EVENT_KEY not configured");
    return NextResponse.json({ queue_id: queueId, decision: "approved", inngest: false });
  }

  const inngestUrl = process.env.INNGEST_BASE_URL ?? "https://inn.gs/e";
  const eventPayload = {
    name: "rova/approval.decided",
    id: `${queueId}:approved-edit:${Date.now()}`,
    data: {
      queue_id: queueId,
      run_id: item.run_id,
      decision: "approved",
      decided_by: "user",
      reason: null,
      edit_delta: editDelta,
    },
  };

  const inngestResp = await fetch(`${inngestUrl}/${inngestEventKey}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(eventPayload),
  });

  if (!inngestResp.ok) {
    console.error("[edit] Inngest dispatch failed:", await inngestResp.text());
    return NextResponse.json({ queue_id: queueId, decision: "approved", inngest: false });
  }

  return NextResponse.json({ queue_id: queueId, decision: "approved", inngest: true, edit_delta: editDelta });
}
