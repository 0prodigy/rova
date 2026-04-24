/**
 * GET /api/action-center/questions
 *
 * List agent_questions for the authenticated user. The Action Center page
 * polls this endpoint every 5s (per brief §"Out of scope — real-time push").
 *
 * Query params:
 *   status  - comma-separated: pending,answered,skipped,expired,cancelled
 *             (default: "pending")
 *   run_id  - filter to a specific run
 *   count   - if "only", returns { count: N } without rows
 *
 * Auth: Supabase session via getAuthUser (x-user-id fallback in dev).
 * RLS enforces user isolation at the DB level; we also filter in-query.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get("status") ?? "pending";
  const runId = searchParams.get("run_id");
  const countOnly = searchParams.get("count") === "only";

  const statuses = statusParam
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  const supabase = createServiceClient();

  let query = supabase
    .from("agent_questions")
    .select(
      countOnly
        ? "id"
        : "id, run_id, step_id, question_text, reasoning, options, answer_value, answer_note, status, expires_at, created_at, answered_at, context"
    )
    .eq("user_id", auth.id)
    .in("status", statuses)
    .order("created_at", { ascending: false });

  if (runId) query = query.eq("run_id", runId);

  const { data, error } = await query;

  if (error) {
    console.error("[action-center] DB error:", error.message);
    return NextResponse.json(
      { error: "Failed to fetch questions" },
      { status: 500 }
    );
  }

  if (countOnly) {
    return NextResponse.json({ count: data?.length ?? 0 });
  }

  return NextResponse.json({ items: data ?? [] });
}
