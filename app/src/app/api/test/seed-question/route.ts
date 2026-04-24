/**
 * POST /api/test/seed-question
 *
 * Creates a synthetic agent_questions row (and the agent_runs row it FKs to)
 * for E2E testing. ONLY available in non-production environments.
 * Returns { id, run_id } for the seeded row.
 *
 * Body: { user_id: string }
 */

import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase";

export async function POST(request: NextRequest): Promise<Response> {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Not available in production" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const userId: string | undefined = body.user_id;

  if (!userId) {
    return NextResponse.json({ error: "user_id required" }, { status: 400 });
  }

  const supabase = createServiceClient();

  // Ensure an agent_runs row exists (agent_questions references it)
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
    console.error("[seed-question] run insert failed:", runErr.message);
    return NextResponse.json(
      { error: "Failed to create test run: " + runErr.message },
      { status: 500 }
    );
  }

  const questionId = crypto.randomUUID();
  const { error: qErr } = await supabase.from("agent_questions").insert({
    id: questionId,
    user_id: userId,
    run_id: runId,
    question_text:
      "Should I prioritise senior recruiters or reach out to all levels?",
    reasoning: "Two distinct audiences showed up in the search — need a call.",
    options: [
      { value: "senior_only", label: "Senior (Director+) only" },
      { value: "all_levels", label: "All levels" },
    ],
    status: "pending",
    idempotency_key: `e2e-seed-question:${questionId}`,
    context: { test: true, seeded_by: "e2e" },
  });

  if (qErr) {
    console.error("[seed-question] insert failed:", qErr.message);
    return NextResponse.json(
      { error: "Failed to create question: " + qErr.message },
      { status: 500 }
    );
  }

  return NextResponse.json(
    { id: questionId, run_id: runId, status: "pending" },
    { status: 201 }
  );
}

export async function DELETE(request: NextRequest): Promise<Response> {
  if (process.env.NODE_ENV === "production") {
    return NextResponse.json(
      { error: "Not available in production" },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const questionId: string | undefined = body.id;
  const runId: string | undefined = body.run_id;

  if (!questionId && !runId) {
    return NextResponse.json(
      { error: "id or run_id required" },
      { status: 400 }
    );
  }

  const supabase = createServiceClient();
  if (questionId) {
    await supabase.from("agent_questions").delete().eq("id", questionId);
  }
  if (runId) {
    await supabase.from("agent_runs").delete().eq("id", runId);
  }

  return NextResponse.json({ ok: true });
}
