/**
 * PUT /api/byok/keys/cap — body { daily_usd_cap }: update only.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";

export async function PUT(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const cap = Number(body?.daily_usd_cap);
  if (!Number.isFinite(cap) || cap < 0 || cap > 999999) {
    return NextResponse.json(
      { error: "daily_usd_cap must be a non-negative number" },
      { status: 400 },
    );
  }

  const sb = createServiceClient();
  const { data, error } = await sb
    .from("user_llm_keys")
    .update({ daily_usd_cap: cap })
    .eq("user_id", userId)
    .select("daily_usd_cap")
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (!data) {
    return NextResponse.json({ error: "no key set" }, { status: 404 });
  }
  return NextResponse.json({ daily_usd_cap: Number(data.daily_usd_cap) });
}
