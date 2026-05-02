// app/src/lib/run-gate.ts
//
// RunGate plan-cap middleware (Phase 2 Slice 2g-billing / commit 4).
//
// TS request-path mirror of the canonical Python engine primitive at
// `system/billing.py`. The Next.js routes (currently `/api/audits/run`)
// call `checkRunGate(...)` BEFORE dispatching the audit subprocess.
//
// PARITY CONTRACT — keep in lockstep with `system/billing.py`
// ───────────────────────────────────────────────────────────
//   1. Subscription resolution.
//      SELECT subscriptions row by user_id (UNIQUE per migration 005).
//        - row missing  →  Free fallback
//        - status ∈ {expired, halted, cancelled} → Free fallback
//        - status = paused        → deny `subscription_paused`
//        - status = past_due      → deny `subscription_paused` (dunning)
//        - status ∈ {active, authenticated} → use joined plan
//      If joined plan_id is null → Free fallback.
//
//   2. Period boundary mapping (off plans.interval, NOT plans.slug):
//        - 'weekly'  → trailing 7 days from now
//        - 'monthly' → start of current calendar month UTC
//        - 'annual'  → start of current calendar year UTC
//        - 'free'    → start of current calendar month UTC
//
//   3. Run count source = `agent_runs`, NOT usage_events (Decision 3).
//      WHERE user_id, product_surface, created_at >= period_start.
//      `product_surface` matches what `system.run.open_run` writes
//      from `Product.slug` on the Python side.
//
//   4. Cap comparison: count >= run_cap → deny `plan_cap_exceeded`.
//      run_cap NULL (Enterprise) → always allow.
//
// If you change one of the four locked semantics here, change the
// matching block in system/billing.py.

import type { SupabaseClient } from "@supabase/supabase-js";

export type GateAllow = {
  kind: "allow";
  plan_slug: string;
  runs_used: number;
  run_cap: number | null;
  period_start: string; // ISO timestamptz
};

export type GateDeny = {
  kind: "deny";
  reason:
    | "plan_cap_exceeded"
    | "subscription_paused"
    | "no_active_plan_for_paid_product";
  plan_slug: string;
  runs_used: number;
  run_cap: number | null;
  period_start: string;
};

export type GateResult = GateAllow | GateDeny;

const FREE_FALLBACK_STATUSES = new Set(["expired", "halted", "cancelled"]);
const PAUSED_STATUSES = new Set(["paused", "past_due"]);

type SubRow = {
  status: string;
  plan_id: string | null;
  plans: {
    slug: string;
    interval: string;
    run_cap_per_month: number | null;
  } | null;
};

type FreePlanRow = {
  slug: string;
  interval: string;
  run_cap_per_month: number | null;
};

/**
 * Map plans.interval → window-start. Mirror of
 * system.billing._period_start_for_interval.
 */
export function periodStartForInterval(interval: string, now: Date): Date {
  if (interval === "weekly") {
    return new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  }
  if (interval === "annual") {
    return new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  }
  // 'monthly', 'free', and any unrecognised value all map to start-of-month UTC
  // (conservative bucket — a bad interval value can't blow the gate open).
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
}

/**
 * Look up the Free plan from the seed catalog. Returns a structural
 * stand-in if the row is missing (migration 010 not applied).
 */
async function resolveFreePlan(
  supabase: SupabaseClient,
): Promise<FreePlanRow> {
  const { data } = await supabase
    .from("plans")
    .select("slug, interval, run_cap_per_month")
    .eq("slug", "free")
    .maybeSingle<FreePlanRow>();
  if (data) return data;
  // Last-resort synthesis. Loud-log via console.warn so prod surfaces
  // the missing seed; still functional.

  console.warn("[run-gate] free plan seed missing; falling back to cap=1/month");
  return { slug: "free", interval: "free", run_cap_per_month: 1 };
}

async function countRuns(
  supabase: SupabaseClient,
  userId: string,
  productSlug: string,
  periodStart: Date,
): Promise<number> {
  const { count, error } = await supabase
    .from("agent_runs")
    .select("id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("product_surface", productSlug)
    .gte("created_at", periodStart.toISOString());
  if (error) {
    // Bias toward allow on count failure rather than locking the user
    // out — the gate is a paywall, not security; but log loudly so
    // we notice. Returning 0 means: "no recorded runs visible; treat
    // as fresh period." Worst case the user gets one extra run on a
    // transient DB blip.

    console.error("[run-gate] count agent_runs failed:", error.message);
    return 0;
  }
  return count ?? 0;
}

/**
 * Async gate check. Resolves to a GateAllow or GateDeny.
 *
 * Caller passes in the SSR-authed `supabase` client (so RLS scopes
 * subscriptions + agent_runs reads to the requesting user). `plans`
 * is publicly readable.
 */
export async function checkRunGate(
  supabase: SupabaseClient,
  userId: string,
  productSlug: string,
): Promise<GateResult> {
  // ── 1. Subscription resolution ────────────────────────────────────
  const { data: subRow } = await supabase
    .from("subscriptions")
    .select(
      "status, plan_id, plans:plan_id (slug, interval, run_cap_per_month)",
    )
    .eq("user_id", userId)
    .maybeSingle<SubRow>();

  let useFreeFallback = false;
  if (!subRow) {
    useFreeFallback = true;
  } else if (PAUSED_STATUSES.has(subRow.status)) {
    // Need a meaningful plan_slug + period_start for the deny payload.
    // Resolve Free + start-of-month (the deny reason is what matters).
    const freePlan = await resolveFreePlan(supabase);
    const periodStart = periodStartForInterval(freePlan.interval, new Date());
    const runsUsed = await countRuns(
      supabase,
      userId,
      productSlug,
      periodStart,
    );
    return {
      kind: "deny",
      reason: "subscription_paused",
      plan_slug: freePlan.slug,
      runs_used: runsUsed,
      run_cap: freePlan.run_cap_per_month,
      period_start: periodStart.toISOString(),
    };
  } else if (FREE_FALLBACK_STATUSES.has(subRow.status)) {
    useFreeFallback = true;
  } else if (subRow.plan_id === null || subRow.plans === null) {
    // Active row but no plan attached → Free fallback.
    useFreeFallback = true;
  }

  let planSlug: string;
  let planInterval: string;
  let runCap: number | null;

  if (useFreeFallback) {
    const free = await resolveFreePlan(supabase);
    planSlug = free.slug;
    planInterval = free.interval;
    runCap = free.run_cap_per_month;
  } else {
    // subRow + subRow.plans non-null guaranteed by branches above.
    const plan = subRow!.plans!;
    planSlug = plan.slug;
    planInterval = plan.interval;
    runCap = plan.run_cap_per_month;
  }

  const periodStart = periodStartForInterval(planInterval, new Date());

  // ── 2. Enterprise / NULL cap → unlimited ──────────────────────────
  if (runCap === null) {
    return {
      kind: "allow",
      plan_slug: planSlug,
      runs_used: 0,
      run_cap: null,
      period_start: periodStart.toISOString(),
    };
  }

  // ── 3. Count + compare ────────────────────────────────────────────
  const runsUsed = await countRuns(supabase, userId, productSlug, periodStart);
  if (runsUsed >= runCap) {
    return {
      kind: "deny",
      reason: "plan_cap_exceeded",
      plan_slug: planSlug,
      runs_used: runsUsed,
      run_cap: runCap,
      period_start: periodStart.toISOString(),
    };
  }

  return {
    kind: "allow",
    plan_slug: planSlug,
    runs_used: runsUsed,
    run_cap: runCap,
    period_start: periodStart.toISOString(),
  };
}
