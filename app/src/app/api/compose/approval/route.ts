/**
 * POST /api/compose/approval
 *
 * Creates an approval_queue row from a Compose-page draft. No agent run
 * is involved (run_id stored as NULL — see migration 020). The row surfaces
 * on /dashboard/approvals alongside agent-driven approvals so the user
 * has a single unified inbox.
 *
 * Body: { content: string; platform: string; source?: string; original_draft?: string }
 * Action type: post_publish
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

interface ComposeApprovalBody {
  content?: string;
  platform?: string;
  source?: string;
  original_draft?: string;
}

export async function POST(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  let body: ComposeApprovalBody;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const content = typeof body.content === "string" ? body.content.trim() : "";
  const platform = typeof body.platform === "string" ? body.platform.trim() : "";

  if (!content) {
    return NextResponse.json({ error: "content is required" }, { status: 400 });
  }
  if (!platform) {
    return NextResponse.json({ error: "platform is required" }, { status: 400 });
  }

  const supabase = createServiceClient();

  const reasoning =
    body.source === "ai_improved"
      ? "Improved from user draft via Compose."
      : body.source === "ai_generated"
      ? "Generated from user topic via Compose."
      : "Manual draft from Compose page.";

  const idempotencyKey = `compose:${auth.id}:${Date.now()}:${Math.random()
    .toString(36)
    .slice(2, 10)}`;

  const { data, error } = await supabase
    .from("approval_queue")
    .insert({
      user_id: auth.id,
      run_id: null, // compose-originated — no agent loop
      step_id: null,
      action_type: "post_publish",
      status: "pending",
      draft_content: content,
      platform,
      reasoning,
      action_payload: body.original_draft
        ? { source: body.source ?? "user_draft", original_draft: body.original_draft }
        : { source: body.source ?? "user_draft" },
      idempotency_key: idempotencyKey,
    })
    .select("id, status, action_type, platform, draft_content, created_at")
    .single();

  if (error) {
    console.error("[compose/approval] insert error:", error.message);
    return NextResponse.json(
      { error: "Failed to create approval queue entry" },
      { status: 500 }
    );
  }

  return NextResponse.json({ approval: data }, { status: 201 });
}
