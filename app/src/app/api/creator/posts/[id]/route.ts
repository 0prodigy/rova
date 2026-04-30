/**
 * /api/creator/posts/[id]
 *   GET    — fetch one
 *   PATCH  — partial update
 *   DELETE — soft-delete (status='archived')
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const ALLOWED_PATCH_FIELDS = new Set([
  "body",
  "hashtags",
  "media_assets",
  "status",
  "scheduled_for",
  "posted_at",
  "external_post_id",
  "external_post_url",
  "metrics",
  "copy_payload",
]);

export async function GET(req: NextRequest, ctx: Ctx) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const sb = createServiceClient();
  const { data, error } = await sb
    .from("creator_posts")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ post: data });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(body)) {
    if (ALLOWED_PATCH_FIELDS.has(k)) patch[k] = body[k];
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "no valid fields" }, { status: 400 });
  }
  const sb = createServiceClient();
  const { data, error } = await sb
    .from("creator_posts")
    .update(patch)
    .eq("id", id)
    .eq("user_id", userId)
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ post: data });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const sb = createServiceClient();
  const { error } = await sb
    .from("creator_posts")
    .update({ status: "archived" })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
