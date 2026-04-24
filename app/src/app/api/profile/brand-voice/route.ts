/**
 * POST | PATCH /api/profile/brand-voice
 *
 * Persist the user's freeform brand-voice paragraph. Both verbs upsert the
 * same column; kept separate so existing integrations can choose. User
 * isolation: writes gated by authenticated user id via `getAuthUser`.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_LEN = 2000;

function sanitise(text: unknown): string {
  if (typeof text !== "string") return "";
  return text.replace(/<[^>]*>/g, "").trim().slice(0, MAX_LEN);
}

async function upsertBrandVoice(userId: string, brandVoice: string) {
  const supabase = createServiceClient();

  // Try updating the row first.
  const { data: existing, error: selectErr } = await supabase
    .from("profiles")
    .select("id")
    .eq("id", userId)
    .maybeSingle();

  if (selectErr) {
    throw new Error(selectErr.message);
  }

  if (existing) {
    const { error } = await supabase
      .from("profiles")
      .update({ brand_voice: brandVoice, updated_at: new Date().toISOString() })
      .eq("id", userId);
    if (error) throw new Error(error.message);
  } else {
    const { error } = await supabase
      .from("profiles")
      .insert({ id: userId, brand_voice: brandVoice });
    if (error) throw new Error(error.message);
  }
}

async function handle(request: NextRequest) {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  let body: { brand_voice?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const brandVoice = sanitise(body.brand_voice);
  if (!brandVoice) {
    return NextResponse.json({ error: "brand_voice is required" }, { status: 400 });
  }

  try {
    await upsertBrandVoice(auth.id, brandVoice);
    return NextResponse.json({ ok: true, brand_voice: brandVoice });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to save brand voice";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export const POST = handle;
export const PATCH = handle;
