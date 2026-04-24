/**
 * GET /api/agent/approvals
 *
 * List approval_queue items for the authenticated user.
 *
 * Query params:
 *   status    - comma-separated: pending,approved,rejected,sent,failed,expired,auto_approved (default: pending,approved)
 *   platform  - filter by platform string
 *   run_id    - filter by run UUID
 *   count     - if "only", returns { count: N } without rows
 *
 * Auth: Supabase session (getAuthUser). RLS also enforced at DB level.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { searchParams } = new URL(request.url);
  const statusParam = searchParams.get("status") ?? "pending";
  const platform = searchParams.get("platform");
  const runId = searchParams.get("run_id");
  const countOnly = searchParams.get("count") === "only";

  const statuses = statusParam.split(",").map((s) => s.trim()).filter(Boolean);

  const supabase = createServiceClient();

  let query = supabase
    .from("approval_queue")
    .select(
      countOnly
        ? "id"
        : "id, run_id, step_id, action_type, status, draft_content, platform, target_handle, target_url, reasoning, action_payload, platform_result, expires_at, created_at, reviewed_at, reviewer_note"
    )
    .eq("user_id", auth.id)
    .in("status", statuses)
    .order("created_at", { ascending: false });

  if (platform) query = query.eq("platform", platform);
  if (runId) query = query.eq("run_id", runId);

  const { data, error, count } = await query;

  if (error) {
    console.error("[approvals] DB error:", error.message);
    return NextResponse.json({ error: "Failed to fetch approvals" }, { status: 500 });
  }

  if (countOnly) {
    return NextResponse.json({ count: data?.length ?? 0 });
  }

  return NextResponse.json({ items: data ?? [] });
}
