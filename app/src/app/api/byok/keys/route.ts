/**
 * /api/byok/keys
 *   POST   — body { provider, key }: validate → encrypt → store.
 *   DELETE — hard-delete the user's key row.
 *
 * Auth: existing dev-auth helper (Supabase session in prod, dev-fallback locally).
 * RLS: encrypted_key never returned to clients; service-role used here for the
 * RPC + the delete.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUserIdOrDev } from "@/lib/dev-auth";
import { createServiceClient } from "@/lib/supabase";
import {
  isProvider,
  last4,
  setUserLlmKey,
  validateProviderKey,
} from "@/lib/byok";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  const provider = body?.provider;
  const key = typeof body?.key === "string" ? body.key.trim() : "";

  if (!isProvider(provider)) {
    return NextResponse.json(
      { error: "provider must be one of: anthropic, openai, gemini" },
      { status: 400 },
    );
  }
  if (!key || key.length < 8) {
    return NextResponse.json({ error: "key is required" }, { status: 400 });
  }

  // Validate against the provider's /v1/models endpoint before persisting.
  const v = await validateProviderKey(provider, key);
  if (!v.ok) {
    return NextResponse.json({ error: v.error }, { status: 400 });
  }

  // Preserve existing daily cap on update; default $5.00 on first insert.
  const sb = createServiceClient();
  const { data: existing } = await sb
    .from("user_llm_keys")
    .select("daily_usd_cap")
    .eq("user_id", userId)
    .maybeSingle();
  const cap = existing ? Number(existing.daily_usd_cap) : 5.0;

  const fp = last4(key);
  await setUserLlmKey({ userId, provider, key, fingerprint: fp, cap });

  return NextResponse.json({ provider, last4: fp, daily_usd_cap: cap });
}

export async function DELETE(req: NextRequest) {
  const userId = await getUserIdOrDev(req);
  if (!userId) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const sb = createServiceClient();
  const { error } = await sb.from("user_llm_keys").delete().eq("user_id", userId);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
