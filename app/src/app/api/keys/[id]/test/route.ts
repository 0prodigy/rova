// POST /api/keys/[id]/test — write back last_test_status='ok'.
//
// Phase 2 Slice 2g-billing / commit 3.
//
// STUB: real provider ping (anthropic /v1/messages?max_tokens=1, openai
// /v1/models, gemini /v1beta/models) is deferred to a follow-up. The
// shape and route are wired so the settings UI's "Test" button (when
// it lands) can call this without re-plumbing.
//
// TODO(2g-followup): real provider ping. Decrypt the key via
// `get_user_llm_key`, hit the provider's cheapest no-cost endpoint,
// write back ok | failed accordingly.

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!id) {
    return NextResponse.json({ error: "missing id" }, { status: 400 });
  }

  const cookieStore = await cookies();
  const ssr = createClient(cookieStore);
  const {
    data: { user },
  } = await ssr.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const svc = createServiceClient();
  const { error } = await svc.rpc("update_user_llm_key_test_status", {
    p_id: id,
    p_user: user.id,
    p_status: "ok",
  });
  if (error) {
    console.error("[api/keys/test] update_user_llm_key_test_status:", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, stub: true }, { status: 200 });
}
