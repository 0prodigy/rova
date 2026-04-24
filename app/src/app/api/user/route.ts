/**
 * DELETE /api/user
 *
 * Deletes the authenticated user's account and all associated data.
 *
 * Steps:
 *   1. Auth (Supabase session or x-user-id fallback)
 *   2. Cancel any active subscription (soft-cancel; status = 'cancelled')
 *   3. Delete owned rows from social_accounts, goals, agent_runs, personas,
 *      recommendations, approval_queue, agent_observations, agent_memory_*,
 *      usage_events, guardrail_events, posts, subscriptions, profiles.
 *      (Most of these have ON DELETE CASCADE on profiles.id, but we do
 *      explicit deletes as defence in depth — profile delete can fail if
 *      an FK was added without cascade.)
 *   4. supabase.auth.admin.deleteUser(user.id) — removes the auth row.
 *   5. Return 200 { ok: true }.
 *
 * This is a destructive, one-way action. Caller MUST have confirmed.
 */

import { NextRequest, NextResponse } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";

export async function DELETE(request: NextRequest): Promise<Response> {
  const auth = await getAuthUser(request);
  if (!auth) return unauthorizedResponse();

  const supabase = createServiceClient();
  const userId = auth.id;

  try {
    // 1. Soft-cancel active subscription (status column exists per migration 003/013).
    await supabase
      .from("subscriptions")
      .update({ status: "cancelled" })
      .eq("user_id", userId)
      .eq("status", "active");

    // 2. Best-effort deletes. Order matters where FKs do not cascade.
    const tables = [
      "approval_queue",
      "agent_observations",
      "agent_steps",
      "agent_runs",
      "agent_memory_short",
      "agent_memory_long",
      "usage_events",
      "guardrail_events",
      "recommendations",
      "personas",
      "posts",
      "goals",
      "social_accounts",
      "subscriptions",
    ];

    for (const table of tables) {
      const { error } = await supabase.from(table).delete().eq("user_id", userId);
      if (error) {
        // Table may not exist in this environment (e.g. a migration not yet run)
        // Log and continue — we still want to delete the auth user.
        console.warn(`[user delete] non-fatal delete error on ${table}:`, error.message);
      }
    }

    // 3. Delete profile row (cascades to remaining FKs on profiles.id).
    await supabase.from("profiles").delete().eq("id", userId);

    // 4. Delete auth user via admin API.
    const { error: authErr } = await supabase.auth.admin.deleteUser(userId);
    if (authErr) {
      // If auth delete fails, the row is orphaned. Surface the error.
      console.error("[user delete] auth.admin.deleteUser failed:", authErr.message);
      return NextResponse.json(
        { error: "Data was removed but account couldn't be fully deleted. Contact support." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error during account deletion";
    console.error("[user delete] unexpected:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
