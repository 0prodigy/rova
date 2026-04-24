/**
 * GET  /api/profile/auto-approve  — fetch current auto_approve settings
 * PATCH /api/profile/auto-approve  — persist auto_approve JSON to profiles table
 *
 * auto_approve shape (stored in profiles.auto_approve jsonb):
 * {
 *   rules: { [action_type: string]: boolean },
 *   grace_minutes: 5 | 15 | 30
 * }
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("auto_approve")
    .eq("id", auth.id)
    .single();

  if (error) {
    return NextResponse.json({ error: "Failed to fetch profile" }, { status: 500 });
  }

  return NextResponse.json({ auto_approve: data?.auto_approve ?? {} });
}

export async function PATCH(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  let body: { auto_approve: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (!body.auto_approve || typeof body.auto_approve !== "object") {
    return NextResponse.json({ error: "auto_approve object required" }, { status: 400 });
  }

  // Validate grace_minutes if provided
  const gm = (body.auto_approve as { grace_minutes?: unknown }).grace_minutes;
  if (gm !== undefined && ![5, 15, 30].includes(gm as number)) {
    return NextResponse.json({ error: "grace_minutes must be 5, 15, or 30" }, { status: 400 });
  }

  const supabase = createServiceClient();
  const { error } = await supabase
    .from("profiles")
    .update({ auto_approve: body.auto_approve })
    .eq("id", auth.id);

  if (error) {
    console.error("[auto-approve] DB update failed:", error.message);
    return NextResponse.json({ error: "Update failed" }, { status: 500 });
  }

  return NextResponse.json({ ok: true, auto_approve: body.auto_approve });
}
