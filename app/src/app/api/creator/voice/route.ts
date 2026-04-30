/**
 * /api/creator/voice
 *   GET  — list current user's brand_voice_profiles
 *   POST — insert a new profile
 *
 * Mirrors the Jobright resume route's auth + service-client pattern.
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
    .from("brand_voice_profiles")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ profiles: data ?? [] });
}

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const sb = createServiceClient();
  const { data, error } = await sb
    .from("brand_voice_profiles")
    .insert({
      user_id: userId,
      name: body.name ?? "My brand voice",
      archetype: body.archetype ?? null,
      niches: body.niches ?? [],
      voice_attributes: body.voice_attributes ?? null,
      audience_archetype: body.audience_archetype ?? null,
      posting_cadence: body.posting_cadence ?? null,
      goals: body.goals ?? null,
    })
    .select()
    .single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ profile: data });
}
