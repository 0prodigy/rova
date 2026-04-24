/**
 * DELETE /api/media/assets/[id] — soft-delete a media asset.
 *
 * Ticket: T-W5-03a.
 * Marks status='deleted' and best-effort removes the file from
 * Supabase Storage.
 */

import { NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { deleteStoragePath } from "@/lib/media/storage";

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(request: Request, ctx: RouteContext) {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const { id } = await ctx.params;
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const supabase = createServiceClient();

  const { data: row, error: loadErr } = await supabase
    .from("media_assets")
    .select("id, user_id, storage_path")
    .eq("id", id)
    .eq("user_id", auth.id)
    .maybeSingle();

  if (loadErr) {
    console.error("[media/assets/:id] load failed:", loadErr.message);
    return NextResponse.json({ error: "Database error" }, { status: 500 });
  }
  if (!row) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  await supabase
    .from("media_assets")
    .update({
      status: "deleted",
      signed_url: null,
      signed_url_expires_at: null,
    })
    .eq("id", id);

  if (row.storage_path) {
    // Best-effort; don't fail the request if storage cleanup fails.
    try {
      await deleteStoragePath(row.storage_path);
    } catch (err) {
      console.warn("[media/assets/:id] storage cleanup failed:", err);
    }
  }

  return NextResponse.json({ ok: true });
}
