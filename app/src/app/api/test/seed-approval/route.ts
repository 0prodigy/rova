/**
 * POST /api/test/seed-approval
 *
 * Creates a synthetic approval_queue row for E2E testing.
 * ONLY available in non-production environments.
 * Returns { id, run_id } for the seeded row.
 *
 * Body: { user_id: string }  (used when no real session is present in test)
 */

import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";

export async function POST(request: NextRequest): Promise<Response> {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not available in production" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const userId: string | undefined = body.user_id;

  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  const supabase = createServiceClient();

  // Ensure an agent_run row exists (approval_queue references it)
  const runId = crypto.randomUUID();
  const { error: runErr } = await supabase.from("agent_runs").insert({
    id: runId,
    user_id: userId,
    goal: "f07_linkedin_interview",
    status: "waiting_approval",
    params: {},
    accounts: {},
    tick: 0,
  });

  if (runErr) {
    console.error("[seed-approval] run insert failed:", runErr.message);
    return NextResponse.json({ error: "Failed to create test run: " + runErr.message }, { status: 500 });
  }

  const approvalId = crypto.randomUUID();
  const { error: aqErr } = await supabase.from("approval_queue").insert({
    id: approvalId,
    user_id: userId,
    run_id: runId,
    action_type: "linkedin_comment",
    status: "pending",
    draft_content: "Congrats on the launch — your journey from IC to VP of Design is exactly the kind of story I find compelling.",
    platform: "linkedin",
    target_handle: "test-recruiter-seed",
    target_url: "https://linkedin.com/in/test-seed",
    reasoning: "Seeded by E2E test runner",
    action_payload: { test: true },
    idempotency_key: `e2e-seed:${approvalId}`,
    expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
  });

  if (aqErr) {
    console.error("[seed-approval] approval insert failed:", aqErr.message);
    return NextResponse.json({ error: "Failed to create approval: " + aqErr.message }, { status: 500 });
  }

  return NextResponse.json({ id: approvalId, run_id: runId, status: "pending" }, { status: 201 });
}

export async function DELETE(request: NextRequest): Promise<Response> {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json({ error: "Not available in production" }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const approvalId: string | undefined = body.id;
  const runId: string | undefined = body.run_id;

  if (!approvalId && !runId) {
    return NextResponse.json({ error: "id or run_id required" }, { status: 400 });
  }

  const supabase = createServiceClient();

  if (approvalId) {
    await supabase.from("approval_queue").delete().eq("id", approvalId);
  }
  if (runId) {
    await supabase.from("agent_runs").delete().eq("id", runId);
  }

  return NextResponse.json({ ok: true });
}
