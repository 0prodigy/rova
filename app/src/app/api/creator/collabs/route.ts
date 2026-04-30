/**
 * /api/creator/collabs
 *   GET  — list current user's brand_collabs
 *   POST — create one
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sb = createServiceClient();
  const { data, error } = await sb
    .from("brand_collabs")
    .select("*")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ collabs: data ?? [] });
}

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  if (!body.brand_name) {
    return NextResponse.json({ error: "brand_name required" }, { status: 400 });
  }
  const sb = createServiceClient();
  const { data, error } = await sb
    .from("brand_collabs")
    .insert({
      user_id: userId,
      brand_name: body.brand_name,
      brand_url: body.brand_url ?? null,
      contact_name: body.contact_name ?? null,
      contact_email: body.contact_email ?? null,
      pitch_status: body.pitch_status ?? "drafted",
      proposed_terms: body.proposed_terms ?? null,
      next_action_due_at: body.next_action_due_at ?? null,
    })
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ collab: data });
}
