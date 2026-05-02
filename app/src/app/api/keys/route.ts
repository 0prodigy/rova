// POST /api/keys — store an encrypted user LLM key.
//
// Phase 2 Slice 2g-billing / commit 3. Plumbs the settings page's
// "Add API key" Form to the migration-010 RPC `add_user_llm_key`,
// which is SECURITY DEFINER and the only writer that knows
// `pgp_sym_encrypt`. We don't see plaintext anywhere except in flight
// from the user's browser → this route → the RPC argument. Plaintext
// never lands in a row, never gets logged.
//
// The fingerprint is sha256(api_key).slice(0, 16). 16 hex chars (= 8
// bytes) is enough to identify a key uniquely in the UI without
// approaching reversibility — the user can recognise their own keys
// across the table without exposing the secret.
//
// Auth: SSR cookies → supabase user. The RPC call goes through the
// service-role client because it's SECURITY DEFINER (REVOKE-ALL +
// GRANT-EXECUTE-TO-service_role per migration 010 lines 165-169).
// We pass the authenticated user.id as p_user; SECURITY DEFINER
// trusts the route to scope correctly.

import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_PROVIDERS = new Set(["anthropic", "openai", "gemini"]);

export function fingerprint(key: string): string {
  return crypto.createHash("sha256").update(key, "utf8").digest("hex").slice(0, 16);
}

export async function POST(req: NextRequest) {
  // 1. Auth — SSR cookies.
  const cookieStore = await cookies();
  const ssr = createClient(cookieStore);
  const {
    data: { user },
  } = await ssr.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // 2. Body shape.
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const provider = typeof body.provider === "string" ? body.provider : "";
  const api_key = typeof body.api_key === "string" ? body.api_key : "";
  const label =
    typeof body.label === "string" && body.label.length > 0
      ? body.label
      : null;
  const daily_usd_cap =
    typeof body.daily_usd_cap === "number" && Number.isFinite(body.daily_usd_cap)
      ? body.daily_usd_cap
      : 5;

  if (!ALLOWED_PROVIDERS.has(provider)) {
    return NextResponse.json(
      { error: "provider must be anthropic | openai | gemini" },
      { status: 400 },
    );
  }
  if (!api_key) {
    return NextResponse.json({ error: "missing api_key" }, { status: 400 });
  }

  // 3. Operator-secret presence.
  const cryptKey = process.env.BYOK_CRYPT_KEY;
  if (!cryptKey) {
    console.error("[api/keys] BYOK_CRYPT_KEY env var missing");
    return NextResponse.json(
      { error: "server misconfigured" },
      { status: 500 },
    );
  }

  // 4. RPC dispatch via service-role client.
  const svc = createServiceClient();
  const { data, error } = await svc.rpc("add_user_llm_key", {
    p_user: user.id,
    p_provider: provider,
    p_key: api_key,
    p_fingerprint: fingerprint(api_key),
    p_cap: daily_usd_cap,
    p_label: label,
    p_crypt_key: cryptKey,
  });
  if (error) {
    console.error("[api/keys] add_user_llm_key failed:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // RPC returns RETURNS uuid; supabase-js exposes scalar in `data`.
  return NextResponse.json({ id: data as string }, { status: 200 });
}
