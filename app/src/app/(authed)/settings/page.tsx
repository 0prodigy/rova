// /settings — eats Rova's own dog food.
//
// Phase 2 Slice 2g-billing / commit 3. The settings page renders
// through the same UI-surface engine primitive every product uses. We
// mint a synthetic goal_id from `uuidv5(NAMESPACE_OID,
// "${user.id}:_settings")` so the (user_id, goal_id) row in
// `public.ui_surface` is stable per user and never collides with a
// real product goal id (which always carries a different namespace
// shape — real goals are gen_random_uuid v4, settings is v5 of the
// fixed namespace).
//
// Behaviour:
//   * Anonymous → redirect /login.
//   * No ui_surface row yet → INSERT the starter spec; on 23505
//     (concurrent INSERT race) re-read.
//   * Always recompute spec.data per-request from {subscriptions,
//     plans, user_llm_keys, agent_runs count}. The persisted spec is
//     the structural template; data is dynamic. We do NOT write the
//     per-request data back into the row — that would create endless
//     write churn for what's effectively a derived view.

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { v5 as uuidv5 } from "uuid";
import { createClient } from "@/utils/supabase/server";
import { SETTINGS_STARTER_SPEC } from "@/lib/settings-starter";
import type { SurfaceSpec } from "@/components/ui-surface/types";
import {
  applySettingsData,
  derive,
  type PlanRow,
  type SubscriptionRow,
  type UserKeyRow,
} from "./derive-data";
import { SettingsActions } from "./settings-actions";

export const dynamic = "force-dynamic";

// RFC-4122 OID namespace. Stable; required by uuidv5.
const NAMESPACE_OID = "6ba7b812-9dad-11d1-80b4-00c04fd430c8";

type UISurfaceRow = {
  id: string;
  current_spec: SurfaceSpec;
  current_version: number;
  updated_at: string;
};

export function settingsGoalId(userId: string): string {
  return uuidv5(`${userId}:_settings`, NAMESPACE_OID);
}

export default async function SettingsPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const goalId = settingsGoalId(user.id);

  // Lazy-create the surface row if absent. This is exactly the pattern
  // /g/[goal_id]/page.tsx uses for chat_thread, swapped to ui_surface.
  let surface: UISurfaceRow | null = null;
  const surfaceRes = await supabase
    .from("ui_surface")
    .select("id, current_spec, current_version, updated_at")
    .eq("goal_id", goalId)
    .maybeSingle<UISurfaceRow>();
  if (surfaceRes.error) {
    return renderError(`surface: ${surfaceRes.error.message}`);
  }
  surface = surfaceRes.data;

  if (!surface) {
    const insRes = await supabase
      .from("ui_surface")
      .insert({
        user_id: user.id,
        goal_id: goalId,
        product: "_settings",
        current_spec: SETTINGS_STARTER_SPEC as unknown as Record<string, unknown>,
      })
      .select("id, current_spec, current_version, updated_at")
      .maybeSingle<UISurfaceRow>();
    if (insRes.error) {
      // 23505 = unique_violation on (user_id, goal_id). Concurrent
      // request created it; re-read.
      if (insRes.error.code === "23505") {
        const reread = await supabase
          .from("ui_surface")
          .select("id, current_spec, current_version, updated_at")
          .eq("goal_id", goalId)
          .maybeSingle<UISurfaceRow>();
        if (reread.error || !reread.data) {
          return renderError(
            `surface create: ${insRes.error.message} (and re-read failed)`,
          );
        }
        surface = reread.data;
      } else {
        return renderError(`surface create: ${insRes.error.message}`);
      }
    } else if (!insRes.data) {
      return renderError("surface create returned no row");
    } else {
      surface = insRes.data;
    }
  }

  // Always compute spec.data per request — never persist.
  // RLS scopes every read to auth.uid() = user_id implicitly.
  const [subRes, plansRes, keysRes, runsRes] = await Promise.all([
    supabase
      .from("subscriptions")
      .select("id, status, current_period_start, current_period_end, plan_id")
      .maybeSingle<SubscriptionRow>(),
    supabase
      .from("plans")
      .select("id, slug, amount_inr, amount_usd, interval, feature_flags"),
    supabase
      .from("user_llm_keys")
      .select(
        "id, provider, label, key_fingerprint, is_default, last_test_status, last_test_at, daily_usd_cap",
      )
      .order("created_at", { ascending: true }),
    countRunsThisPeriod(supabase, user.id),
  ]);

  // None of these are fatal — the page should still render even if a
  // single side-table read fails. Surface a warning bar at most.
  if (subRes.error) console.error("[settings] subscription:", subRes.error);
  if (plansRes.error) console.error("[settings] plans:", plansRes.error);
  if (keysRes.error) console.error("[settings] keys:", keysRes.error);

  const data = derive({
    subscription: subRes.data ?? null,
    plans: (plansRes.data as PlanRow[] | null) ?? [],
    keys: (keysRes.data as UserKeyRow[] | null) ?? [],
    runs_this_period: runsRes,
  });

  const renderedSpec = applySettingsData(SETTINGS_STARTER_SPEC, data);

  return (
    <main className="mx-auto max-w-4xl p-6 text-sm">
      <header className="mb-4 flex items-center justify-between">
        <h1 className="sr-only">Settings</h1>
        <div className="text-xs text-muted-foreground">
          v{surface.current_version} · {surface.updated_at}
        </div>
      </header>
      <SettingsActions spec={renderedSpec} userEmail={user.email ?? ""} />
    </main>
  );
}

/**
 * Best-effort count of agent_runs the user started in the current
 * billing period (or, lacking an active subscription, the current
 * calendar month UTC). Surfaced in a KPI; not load-bearing for any
 * gate, so a transient failure returns 0 + logs.
 */
async function countRunsThisPeriod(
  supabase: ReturnType<typeof createClient>,
  userId: string,
): Promise<number> {
  // First-month-of-current-UTC-month is the simplest defensible window
  // until plan-enforce middleware (commit 4) carries the real period
  // edges through.
  const now = new Date();
  const since = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0),
  ).toISOString();
  const { count, error } = await supabase
    .from("agent_runs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .gte("created_at", since);
  if (error) {
    console.error("[settings] runs count:", error);
    return 0;
  }
  return count ?? 0;
}

function renderError(message: string) {
  return (
    <main className="mx-auto max-w-4xl p-6 text-sm">
      <h1 className="text-2xl font-semibold text-foreground">Settings</h1>
      <div
        className="mt-4 rounded-[2px] border border-[var(--red)]/40 bg-[var(--bg-2)] p-4 text-[var(--red)]"
        role="alert"
      >
        Failed to load: {message}
      </div>
    </main>
  );
}
