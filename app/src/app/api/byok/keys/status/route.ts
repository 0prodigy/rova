/**
 * GET /api/byok/keys/status
 * Returns the user's current BYOK status (no plaintext, no ciphertext).
 *   { provider, last4, last_validated_at, daily_usd_cap, spent_today_usd }
 *   — or { provider: null } when none stored.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import { checkDailyCap } from "@/lib/byok";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const sb = createServiceClient();
  const { data, error } = await sb
    .from("user_llm_keys")
    .select("provider, key_fingerprint, daily_usd_cap, last_validated_at, last_used_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });

  if (!data) {
    return NextResponse.json({ provider: null });
  }

  // Best-effort cap usage for the UI; safe to fail open.
  let usage = { spent_usd: 0, cap_usd: Number(data.daily_usd_cap) };
  try {
    usage = await checkDailyCap(userId, Number(data.daily_usd_cap));
  } catch (e) {
    console.warn("[byok/status] daily cap query failed:", e);
  }

  return NextResponse.json({
    provider: data.provider,
    last4: data.key_fingerprint,
    daily_usd_cap: Number(data.daily_usd_cap),
    last_validated_at: data.last_validated_at,
    last_used_at: data.last_used_at,
    spent_today_usd: usage.spent_usd,
  });
}
