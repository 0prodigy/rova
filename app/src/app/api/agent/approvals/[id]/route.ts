/**
 * GET /api/agent/approvals/[id]
 *
 * Fetch a single approval_queue item with its full payload.
 * Ownership enforced: user_id must match authenticated user.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { id: queueId } = await params;
  const supabase = createServiceClient();

  const { data, error } = await supabase
    .from("approval_queue")
    .select("*")
    .eq("id", queueId)
    .eq("user_id", auth.id)
    .single();

  if (error || !data) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  return NextResponse.json({ item: data });
}
