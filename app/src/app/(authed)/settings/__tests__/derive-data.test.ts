// derive-data.test.ts — pure-function tests for the settings page's
// data derivation + spec overlay.
//
// Phase 2 Slice 2g-billing / commit 3. The full SSR component is
// expensive to test (mocks for next/headers, next/navigation, supabase
// client). Instead we exercise the data-shaping helper in isolation;
// it carries the per-render logic the page composes.

import { describe, expect, it } from "vitest";
import {
  applySettingsData,
  derive,
  type DeriveInput,
  type PlanRow,
  type SubscriptionRow,
  type UserKeyRow,
} from "../derive-data";
import { SETTINGS_STARTER_SPEC } from "@/lib/settings-starter";

const PLAN_FREE: PlanRow = {
  id: "plan-free",
  slug: "free",
  amount_inr: 0,
  amount_usd: 0,
  interval: "free",
  feature_flags: { tier: "free" },
};

const PLAN_PRO_MONTHLY: PlanRow = {
  id: "plan-pro-monthly",
  slug: "pro_monthly",
  amount_inr: 1499,
  amount_usd: 1900,
  interval: "monthly",
  feature_flags: { tier: "pro" },
};

const SUB_ACTIVE: SubscriptionRow = {
  id: "sub-1",
  status: "active",
  current_period_start: "2026-05-01T00:00:00Z",
  current_period_end: "2026-06-01T00:00:00Z",
  plan_id: "plan-pro-monthly",
};

const KEY_OPENAI: UserKeyRow = {
  id: "key-1",
  provider: "openai",
  label: "main",
  key_fingerprint: "deadbeefcafe1234",
  is_default: true,
  last_test_status: "ok",
  last_test_at: "2026-05-02T00:00:00Z",
  daily_usd_cap: 5,
};

describe("derive", () => {
  it("renders 'Free' / 0 / '—' for an unsubscribed user with no keys", () => {
    const input: DeriveInput = {
      subscription: null,
      plans: [PLAN_FREE, PLAN_PRO_MONTHLY],
      keys: [],
      runs_this_period: 0,
    };
    const out = derive(input);
    expect(out.current_plan).toBe("Free");
    expect(out.runs_this_period).toBe(0);
    expect(out.next_billing).toBe("—");
    expect(out.keys).toEqual([]);
  });

  it("formats next_billing only when subscription is active", () => {
    const out = derive({
      subscription: SUB_ACTIVE,
      plans: [PLAN_FREE, PLAN_PRO_MONTHLY],
      keys: [],
      runs_this_period: 12,
    });
    expect(out.current_plan).toBe("Pro Monthly");
    expect(out.runs_this_period).toBe(12);
    // Locale-dependent string; check the key bits.
    expect(out.next_billing).toContain("2026");
    expect(out.next_billing).toContain("Jun");
    expect(out.next_billing).toContain("1");
  });

  it("returns '—' for next_billing when status is not 'active'", () => {
    const out = derive({
      subscription: { ...SUB_ACTIVE, status: "paused" },
      plans: [PLAN_PRO_MONTHLY],
      keys: [],
      runs_this_period: 0,
    });
    expect(out.next_billing).toBe("—");
  });

  it("maps user_llm_keys rows into the table-row shape", () => {
    const out = derive({
      subscription: null,
      plans: [PLAN_FREE],
      keys: [KEY_OPENAI, { ...KEY_OPENAI, id: "key-2", label: null, is_default: false, last_test_status: null }],
      runs_this_period: 0,
    });
    expect(out.keys).toHaveLength(2);
    expect(out.keys[0]).toMatchObject({
      id: "key-1",
      provider: "openai",
      label: "main",
      fingerprint: "deadbeefcafe1234",
      is_default: true,
      last_test_status: "ok",
    });
    // Null label coerces to empty string; null status to 'untested'.
    expect(out.keys[1]).toMatchObject({
      id: "key-2",
      label: "",
      is_default: false,
      last_test_status: "untested",
    });
  });

  it("coerces numeric/string daily_usd_cap to a number", () => {
    const out = derive({
      subscription: null,
      plans: [PLAN_FREE],
      keys: [
        { ...KEY_OPENAI, id: "k-num", daily_usd_cap: 7.5 },
        { ...KEY_OPENAI, id: "k-str", daily_usd_cap: "12.34" },
        { ...KEY_OPENAI, id: "k-null", daily_usd_cap: null },
      ],
      runs_this_period: 0,
    });
    expect(out.keys[0].daily_usd_cap).toBe(7.5);
    expect(out.keys[1].daily_usd_cap).toBeCloseTo(12.34);
    expect(out.keys[2].daily_usd_cap).toBe(0);
  });

  it("falls back to slug name for unknown plan slugs", () => {
    const out = derive({
      subscription: { ...SUB_ACTIVE, plan_id: "unknown-plan" },
      plans: [{ ...PLAN_PRO_MONTHLY, id: "unknown-plan", slug: "mystery_plan" }],
      keys: [],
      runs_this_period: 1,
    });
    expect(out.current_plan).toBe("mystery_plan");
  });
});

describe("applySettingsData", () => {
  it("returns a clone — mutation does not touch the starter", () => {
    const data = derive({
      subscription: SUB_ACTIVE,
      plans: [PLAN_PRO_MONTHLY],
      keys: [KEY_OPENAI],
      runs_this_period: 7,
    });
    const out = applySettingsData(SETTINGS_STARTER_SPEC, data);
    expect(out).not.toBe(SETTINGS_STARTER_SPEC);
    expect(out.components).not.toBe(SETTINGS_STARTER_SPEC.components);
    // Starter still has the placeholder values.
    const starterKpiPlan = SETTINGS_STARTER_SPEC.components["s-kpi-plan"];
    if (starterKpiPlan.type === "KPI") {
      expect(starterKpiPlan.props.value).toBe("Free");
    }
    const starterKeys = SETTINGS_STARTER_SPEC.components["s-keys-table"];
    if (starterKeys.type === "Table") {
      expect(starterKeys.props.rows).toEqual([]);
    }
  });

  it("populates KPI values from data", () => {
    const data = derive({
      subscription: SUB_ACTIVE,
      plans: [PLAN_PRO_MONTHLY],
      keys: [],
      runs_this_period: 7,
    });
    const out = applySettingsData(SETTINGS_STARTER_SPEC, data);
    const kpiPlan = out.components["s-kpi-plan"];
    const kpiRuns = out.components["s-kpi-runs"];
    const kpiNext = out.components["s-kpi-next"];
    if (kpiPlan.type !== "KPI") throw new Error("expected KPI");
    if (kpiRuns.type !== "KPI") throw new Error("expected KPI");
    if (kpiNext.type !== "KPI") throw new Error("expected KPI");
    expect(kpiPlan.props.value).toBe("Pro Monthly");
    expect(kpiRuns.props.value).toBe(7);
    expect(kpiNext.props.value).toContain("Jun");
  });

  it("populates Table rows from keys", () => {
    const data = derive({
      subscription: null,
      plans: [PLAN_FREE],
      keys: [KEY_OPENAI],
      runs_this_period: 0,
    });
    const out = applySettingsData(SETTINGS_STARTER_SPEC, data);
    const t = out.components["s-keys-table"];
    if (t.type !== "Table") throw new Error("expected Table");
    expect(t.props.rows).toHaveLength(1);
    expect(t.props.rows[0]).toMatchObject({
      provider: "openai",
      label: "main",
      fingerprint: "deadbeefcafe1234",
      is_default: true,
    });
  });

  it("preserves all 19 components (no drops)", () => {
    const data = derive({
      subscription: null,
      plans: [],
      keys: [],
      runs_this_period: 0,
    });
    const out = applySettingsData(SETTINGS_STARTER_SPEC, data);
    expect(Object.keys(out.components).sort()).toEqual(
      Object.keys(SETTINGS_STARTER_SPEC.components).sort(),
    );
  });

  it("attaches data object to the spec for the renderer", () => {
    const data = derive({
      subscription: SUB_ACTIVE,
      plans: [PLAN_PRO_MONTHLY],
      keys: [KEY_OPENAI],
      runs_this_period: 3,
    });
    const out = applySettingsData(SETTINGS_STARTER_SPEC, data);
    expect(out.data).toMatchObject({
      current_plan: "Pro Monthly",
      runs_this_period: 3,
    });
    expect(Array.isArray((out.data as { keys?: unknown[] }).keys)).toBe(true);
  });
});
