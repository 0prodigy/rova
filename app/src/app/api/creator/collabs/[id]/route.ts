/**
 * /api/creator/collabs/[id]
 *   GET    — fetch one
 *   PATCH  — partial update (status, agreed_terms, append to pitch_thread)
 *   DELETE — soft-delete (status='closed_lost')
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

type Ctx = { params: Promise<{ id: string }> };

const ALLOWED = new Set([
  "brand_url",
  "contact_name",
  "contact_email",
  "pitch_status",
  "proposed_terms",
  "agreed_terms",
  "pitch_thread",
  "next_action_due_at",
]);

export async function GET(req: NextRequest, ctx: Ctx) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const sb = createServiceClient();
  const { data, error } = await sb
    .from("brand_collabs")
    .select("*")
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ collab: data });
}

export async function PATCH(req: NextRequest, ctx: Ctx) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const body = await req.json().catch(() => ({}));
  const patch: Record<string, unknown> = {};
  for (const k of Object.keys(body)) if (ALLOWED.has(k)) patch[k] = body[k];

  // Convenience: append a single message to pitch_thread instead of replacing it.
  if (
    body.append_message &&
    typeof body.append_message === "object" &&
    !patch.pitch_thread
  ) {
    const sb0 = createServiceClient();
    const { data: cur } = await sb0
      .from("brand_collabs")
      .select("pitch_thread")
      .eq("id", id)
      .eq("user_id", userId)
      .maybeSingle();
    const existing = Array.isArray(cur?.pitch_thread) ? cur!.pitch_thread : [];
    patch.pitch_thread = [
      ...existing,
      { ...body.append_message, ts: new Date().toISOString() },
    ];
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "no valid fields" }, { status: 400 });
  }

  const sb = createServiceClient();
  const { data, error } = await sb
    .from("brand_collabs")
    .update(patch)
    .eq("id", id)
    .eq("user_id", userId)
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ collab: data });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const sb = createServiceClient();
  const { error } = await sb
    .from("brand_collabs")
    .update({ pitch_status: "closed_lost" })
    .eq("id", id)
    .eq("user_id", userId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
