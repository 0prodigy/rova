/**
 * /api/jobright/applications/[id]
 *   PATCH  — update status / notes / next-action / etc.
 *   DELETE — remove tracker row
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

const VALID_STATUSES = new Set([
  "saved", "applied", "interview", "offer", "rejected", "withdrawn",
]);

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const body = await req.json();

  const patch: Record<string, unknown> = {};
  if (typeof body.status === "string" && VALID_STATUSES.has(body.status)) {
    patch.status = body.status;
    patch.last_action_at = new Date().toISOString();
  }
  if (typeof body.notes === "string") patch.notes = body.notes;
  if (typeof body.next_action_due_at === "string" || body.next_action_due_at === null) {
    patch.next_action_due_at = body.next_action_due_at;
  }
  patch.updated_at = new Date().toISOString();

  const sb = createServiceClient();
  const { data, error } = await sb
    .from("application_tracker")
    .update(patch)
    .eq("id", id)
    .eq("user_id", userId)
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ application: data });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const sb = createServiceClient();
  const { error } = await sb
    .from("application_tracker")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
