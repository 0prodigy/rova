// POST /api/account/delete — confirm-gated account deletion.
//
// Phase 2 Slice 2g-billing / commit 3. Caller posts `{confirm}` which
// must equal the authenticated user's email exactly. Mismatch → 403.
// Match → service-role admin-API delete. The supabase admin client
// requires the service role key (gated by createServiceClient).
//
// Cascade: profiles.id has ON DELETE CASCADE from auth.users; every
// downstream table references profiles.id with ON DELETE CASCADE
// (verify-as-you-go via migrations 001/003/005/006/008/010). The
// admin delete drops auth.users → profiles → cascades to ext schemas.

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  // 1. Auth.
  const cookieStore = await cookies();
  const ssr = createClient(cookieStore);
  const {
    data: { user },
  } = await ssr.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // 2. Confirm-gate.
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const confirm = typeof body.confirm === "string" ? body.confirm : "";
  if (!user.email || confirm !== user.email) {
    return NextResponse.json(
      { error: "confirm does not match account email" },
      { status: 403 },
    );
  }

  // 3. Service-role admin delete.
  const svc = createServiceClient();
  // supabase-js admin API: requires service role key. If the env wires
  // a publishable key here by mistake, deleteUser will 401 — surface
  // as a 500 with the message rather than silently succeeding.
  const { error } = await svc.auth.admin.deleteUser(user.id);
  if (error) {
    console.error("[api/account/delete] admin.deleteUser failed:", error);
    return NextResponse.json(
      { error: error.message ?? "delete failed" },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
