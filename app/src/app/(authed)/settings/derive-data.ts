// derive-data.ts — pure helpers that transform DB rows into the
// `spec.data` payload + per-component prop overlay the settings page
// renders.
//
// Phase 2 Slice 2g-billing / commit 3. Extracted so vitest can exercise
// the data-derivation logic without spinning up an async server
// component (which requires mocking next/headers, next/navigation, AND
// the supabase client). The page composes:
//
//     applySettingsData(SETTINGS_STARTER_SPEC, derive(rows))
//
// `derive` is pure (DB rows in → plain object out); `applySettingsData`
// merges that object into a clone of the starter spec, populating
// `spec.data` and overlaying KPI values + Table rows that depend on
// runtime data.
//
// We mutate a CLONE only — the persisted starter row is never touched.
// The architect plan §2g says "structural template stays in the row,
// data is dynamic per request" — write-churn-free.

import type {
  KPIProps,
  SurfaceComponent,
  SurfaceSpec,
  TableProps,
} from "@/components/ui-surface/types";

export type SubscriptionRow = {
  id: string;
  status: string;
  current_period_start: string | null;
  current_period_end: string | null;
  plan_id: string | null;
};

export type PlanRow = {
  id: string;
  slug: string;
  amount_inr: number | null;
  amount_usd: number | null;
  interval: string;
  feature_flags: Record<string, unknown> | null;
};

export type UserKeyRow = {
  id: string;
  provider: string;
  label: string | null;
  key_fingerprint: string;
  is_default: boolean;
  last_test_status: string | null;
  last_test_at: string | null;
  daily_usd_cap: number | string | null;
};

export type DeriveInput = {
  subscription: SubscriptionRow | null;
  plans: PlanRow[];
  keys: UserKeyRow[];
  /** Total agent_runs by this user that started in the current billing
   * period (or this calendar month if there is no active subscription). */
  runs_this_period: number;
};

export type SettingsData = {
  current_plan: string;
  runs_this_period: number;
  next_billing: string;
  keys: Array<{
    id: string;
    provider: string;
    label: string;
    fingerprint: string;
    is_default: boolean;
    last_test_status: string;
    daily_usd_cap: number;
  }>;
};

const ISO_DATE_RE = /^(\d{4}-\d{2}-\d{2})/;

/** "2026-05-31T..." → "May 31, 2026"; null/invalid → "—". */
function formatBillingDate(iso: string | null): string {
  if (!iso) return "—";
  const m = iso.match(ISO_DATE_RE);
  if (!m) return "—";
  const d = new Date(`${m[1]}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** Turn a plan slug into the human label shown in the KPI card. */
function planLabel(slug: string | null): string {
  if (!slug) return "Free";
  switch (slug) {
    case "free":
      return "Free";
    case "weekly":
      return "Weekly";
    case "pro_monthly":
      return "Pro Monthly";
    case "pro_annual":
      return "Pro Annual";
    case "enterprise":
      return "Enterprise";
    default:
      return slug;
  }
}

export function derive(input: DeriveInput): SettingsData {
  const sub = input.subscription;
  const plan =
    sub && sub.plan_id
      ? input.plans.find((p) => p.id === sub.plan_id) ?? null
      : null;
  const slug = plan?.slug ?? null;

  return {
    current_plan: planLabel(slug),
    runs_this_period: input.runs_this_period,
    next_billing:
      sub && sub.status === "active"
        ? formatBillingDate(sub.current_period_end)
        : "—",
    keys: input.keys.map((k) => ({
      id: k.id,
      provider: k.provider,
      label: k.label ?? "",
      fingerprint: k.key_fingerprint,
      is_default: !!k.is_default,
      last_test_status: k.last_test_status ?? "untested",
      daily_usd_cap:
        typeof k.daily_usd_cap === "number"
          ? k.daily_usd_cap
          : typeof k.daily_usd_cap === "string"
            ? Number.parseFloat(k.daily_usd_cap)
            : 0,
    })),
  };
}

/**
 * Returns a shallow-cloned spec with `data` populated and the three
 * runtime-dependent components (kpi-plan, kpi-runs, kpi-next, keys-table)
 * patched. The starter spec passed in is NEVER mutated.
 */
export function applySettingsData(
  starter: SurfaceSpec,
  data: SettingsData,
): SurfaceSpec {
  const components: Record<string, SurfaceComponent> = {};
  for (const [id, comp] of Object.entries(starter.components)) {
    components[id] = comp;
  }

  const kpiPlan = components["s-kpi-plan"];
  if (kpiPlan && kpiPlan.type === "KPI") {
    const next: KPIProps = { ...kpiPlan.props, value: data.current_plan };
    components["s-kpi-plan"] = { type: "KPI", props: next };
  }
  const kpiRuns = components["s-kpi-runs"];
  if (kpiRuns && kpiRuns.type === "KPI") {
    const next: KPIProps = { ...kpiRuns.props, value: data.runs_this_period };
    components["s-kpi-runs"] = { type: "KPI", props: next };
  }
  const kpiNext = components["s-kpi-next"];
  if (kpiNext && kpiNext.type === "KPI") {
    const next: KPIProps = { ...kpiNext.props, value: data.next_billing };
    components["s-kpi-next"] = { type: "KPI", props: next };
  }
  const keysTable = components["s-keys-table"];
  if (keysTable && keysTable.type === "Table") {
    const next: TableProps = {
      ...keysTable.props,
      rows: data.keys.map((k) => ({
        provider: k.provider,
        label: k.label,
        fingerprint: k.fingerprint,
        last_test_status: k.last_test_status,
        is_default: k.is_default,
      })),
    };
    components["s-keys-table"] = { type: "Table", props: next };
  }

  return {
    ...starter,
    components,
    data: data as unknown as Record<string, unknown>,
  };
}
