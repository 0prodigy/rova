/**
 * /api/jobright/resumes/[id]
 *   PATCH  — update fields (e.g. set primary, rename)
 *   DELETE — remove resume + storage object
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const sb = createServiceClient();
  const body = await req.json();

  const patch: Record<string, unknown> = {};
  if (typeof body.name === "string") patch.name = body.name;
  if (typeof body.is_primary === "boolean") patch.is_primary = body.is_primary;
  if (typeof body.raw_text === "string") patch.raw_text = body.raw_text;
  patch.updated_at = new Date().toISOString();

  const { data, error } = await sb
    .from("user_resumes")
    .update(patch)
    .eq("id", id)
    .eq("user_id", userId)
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (body.is_primary === true) {
    await sb
      .from("user_resumes")
      .update({ is_primary: false })
      .eq("user_id", userId)
      .neq("id", id);
  }

  return NextResponse.json({ resume: data });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;
  const sb = createServiceClient();

  const { data: row } = await sb
    .from("user_resumes")
    .select("storage_path")
    .eq("id", id)
    .eq("user_id", userId)
    .single();
  if (row?.storage_path) {
    await sb.storage.from("resumes").remove([row.storage_path]);
  }
  const { error } = await sb
    .from("user_resumes")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
