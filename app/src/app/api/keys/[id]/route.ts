// DELETE /api/keys/[id] — remove a stored LLM key.
//
// Phase 2 Slice 2g-billing / commit 3. RLS on `user_llm_keys` already
// enforces `auth.uid() = user_id` for DELETE (migration 003 lines
// 53-55), so we use the SSR-authed client and let Postgres scope the
// deletion. A user trying to delete somebody else's row simply hits
// "0 rows affected" — supabase-js returns no error in that case, so
// we can't distinguish "wasn't yours" from "didn't exist". That's the
// intended behaviour: don't leak existence info.

import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!id) {
    return NextResponse.json({ error: "missing id" }, { status: 400 });
  }

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const { error } = await supabase
    .from("user_llm_keys")
    .delete()
    .eq("id", id);
  if (error) {
    console.error("[api/keys DELETE]", error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true }, { status: 200 });
}
