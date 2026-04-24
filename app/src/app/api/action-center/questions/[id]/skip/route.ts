/**
 * POST /api/action-center/questions/[id]/skip
 *
 * Mark an agent_questions row as skipped and emit rova/question.answered
 * with status='skipped' so the paused Inngest step resumes with a fallback.
 *
 * Body: { reason?: string }  (stored in answer_note for audit)
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { emitQuestionAnswered } from "../answer/route";

interface SkipBody {
  reason?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { id: questionId } = await params;
  const body: SkipBody = await request.json().catch(() => ({}));
  const reason = body.reason ? body.reason.toString().slice(0, 500) : null;

  const supabase = createServiceClient();

  const { data: question, error: fetchErr } = await supabase
    .from("agent_questions")
    .select("id, run_id, user_id, status")
    .eq("id", questionId)
    .single();

  if (fetchErr || !question) {
    return NextResponse.json({ error: "Question not found" }, { status: 404 });
  }

  if (question.user_id !== auth.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (question.status !== "pending") {
    return NextResponse.json(
      { error: `Question already ${question.status}` },
      { status: 409 }
    );
  }

  const nowIso = new Date().toISOString();
  const { error: updateErr } = await supabase
    .from("agent_questions")
    .update({
      status: "skipped",
      answer_note: reason,
      answered_at: nowIso,
    })
    .eq("id", questionId);

  if (updateErr) {
    console.error("[action-center/skip] update failed:", updateErr.message);
    return NextResponse.json(
      { error: "Failed to record skip" },
      { status: 500 }
    );
  }

  const dispatched = await emitQuestionAnswered({
    question_id: questionId,
    run_id: question.run_id,
    answer_value: null,
    answer_note: reason,
    status: "skipped",
  });

  return NextResponse.json({
    question_id: questionId,
    status: "skipped",
    dispatched,
  });
}
