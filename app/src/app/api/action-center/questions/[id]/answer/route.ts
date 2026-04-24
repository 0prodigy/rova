/**
 * POST /api/action-center/questions/[id]/answer
 *
 * Record the user's answer to an agent_questions row and emit
 * rova/question.answered.<id> so the paused Inngest step resumes.
 *
 * Body: { answer_value: string, answer_note?: string }
 *
 * Validates:
 *   - user owns the question (RLS + explicit check)
 *   - status is 'pending'
 *   - not expired (expires_at >= now)
 *
 * Returns 200 { question_id, status: "answered", dispatched: bool }
 *   dispatched=false indicates the Inngest emit failed or was not configured.
 *   The DB write still happens so the UI reflects the answer.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

interface AnswerBody {
  answer_value?: string;
  answer_note?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { id: questionId } = await params;
  const body: AnswerBody = await request.json().catch(() => ({}));
  const answerValue = (body.answer_value ?? "").toString().trim();
  const answerNote = body.answer_note ? body.answer_note.toString() : null;

  if (!answerValue) {
    return NextResponse.json(
      { error: "answer_value required" },
      { status: 400 }
    );
  }
  if (answerValue.length > 2000) {
    return NextResponse.json(
      { error: "answer_value too long (max 2000 chars)" },
      { status: 400 }
    );
  }

  const supabase = createServiceClient();

  const { data: question, error: fetchErr } = await supabase
    .from("agent_questions")
    .select("id, run_id, user_id, status, expires_at")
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

  if (
    question.expires_at &&
    new Date(question.expires_at).getTime() < Date.now()
  ) {
    // Best-effort mark expired
    await supabase
      .from("agent_questions")
      .update({ status: "expired" })
      .eq("id", questionId);
    return NextResponse.json({ error: "Question has expired" }, { status: 410 });
  }

  const nowIso = new Date().toISOString();
  const { error: updateErr } = await supabase
    .from("agent_questions")
    .update({
      status: "answered",
      answer_value: answerValue,
      answer_note: answerNote,
      answered_at: nowIso,
    })
    .eq("id", questionId);

  if (updateErr) {
    console.error("[action-center] update failed:", updateErr.message);
    return NextResponse.json(
      { error: "Failed to record answer" },
      { status: 500 }
    );
  }

  // Emit rova/question.answered.<id> so paused Inngest step resumes.
  const dispatched = await emitQuestionAnswered({
    question_id: questionId,
    run_id: question.run_id,
    answer_value: answerValue,
    answer_note: answerNote,
    status: "answered",
  });

  return NextResponse.json({
    question_id: questionId,
    status: "answered",
    dispatched,
  });
}

// ── Inngest emit helper ────────────────────────────────────────────────────

export async function emitQuestionAnswered(data: {
  question_id: string;
  run_id: string | null;
  answer_value: string | null;
  answer_note: string | null;
  status: "answered" | "skipped";
}): Promise<boolean> {
  const inngestEventKey = process.env.INNGEST_EVENT_KEY;
  if (!inngestEventKey) {
    console.warn("[action-center] INNGEST_EVENT_KEY not set; skipping dispatch");
    return false;
  }
  const base = process.env.INNGEST_BASE_URL ?? "https://inn.gs/e";
  try {
    const resp = await fetch(`${base}/${inngestEventKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "rova/question.answered",
        id: `${data.question_id}:${data.status}:${Date.now()}`,
        data,
      }),
    });
    if (!resp.ok) {
      const text = await resp.text();
      console.error("[action-center] Inngest send failed:", text);
      return false;
    }
    return true;
  } catch (exc) {
    console.error("[action-center] Inngest emit exception:", exc);
    return false;
  }
}
