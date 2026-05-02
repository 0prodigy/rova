// run-gate.test.ts — tests for app/src/lib/run-gate.ts.
//
// Phase 2 Slice 2g-billing / commit 4. Mirrors the pytest cases in
// rova-agent/tests/test_billing_run_gate.py to keep the parity contract
// honest. If a semantic shifts in `system/billing.py` and not here, one
// of these tests should fail.
//
// We hand-roll a tiny supabase client stub. The Supabase JS client's
// query builder is fluent (.from().select().eq().eq().gte() etc), so
// each table-handler returns a chain that captures the relevant args
// and ends in a Promise<{data, error, count}>.

import { describe, it, expect, vi } from "vitest";
import {
  checkRunGate,
  periodStartForInterval,
  type GateResult,
} from "../run-gate";

// ── Stub builder ─────────────────────────────────────────────────────────

type StubOptions = {
  subscription: {
    status: string;
    plan_id: string | null;
    plans: {
      slug: string;
      interval: string;
      run_cap_per_month: number | null;
    } | null;
  } | null;
  freePlan: {
    slug: string;
    interval: string;
    run_cap_per_month: number | null;
  };
  runCount: number;
};

function buildSupabaseStub(opts: StubOptions) {
  const counted: { userId?: string; product?: string; periodStart?: string } = {};

  const subscriptionsChain = {
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({ data: opts.subscription, error: null }),
      }),
    }),
  };

  const plansChain = {
    select: () => ({
      eq: () => ({
        maybeSingle: async () => ({ data: opts.freePlan, error: null }),
      }),
    }),
  };

  const agentRunsChain = {
    select: () => ({
      eq: (col1: string, val1: string) => ({
        eq: (col2: string, val2: string) => ({
          gte: async (col3: string, val3: string) => {
            // Capture the args RunGate passed for assertions.
            if (col1 === "user_id") counted.userId = val1;
            if (col2 === "product_surface") counted.product = val2;
            if (col3 === "created_at") counted.periodStart = val3;
            return { count: opts.runCount, error: null };
          },
        }),
      }),
    }),
  };

  return {
    counted,
    client: {
      from: (table: string) => {
        if (table === "subscriptions") return subscriptionsChain;
        if (table === "plans") return plansChain;
        if (table === "agent_runs") return agentRunsChain;
        throw new Error(`unexpected from(${table})`);
      },
    } as never, // SupabaseClient cast — we only use the methods above.
  };
}

const FREE_PLAN = {
  slug: "free",
  interval: "free",
  run_cap_per_month: 1,
};
const PRO_MONTHLY_PLAN = {
  slug: "pro_monthly",
  interval: "monthly",
  run_cap_per_month: 30,
};
const WEEKLY_PLAN = {
  slug: "weekly",
  interval: "weekly",
  run_cap_per_month: 20,
};
const ENTERPRISE_PLAN = {
  slug: "enterprise",
  interval: "annual",
  run_cap_per_month: null,
};

const USER_ID = "44444444-4444-4444-4444-444444444444";

// ── periodStartForInterval ──────────────────────────────────────────────

describe("periodStartForInterval", () => {
  const now = new Date(Date.UTC(2026, 4, 15, 12, 0, 0)); // 2026-05-15T12:00:00Z

  it("weekly = trailing 7 days", () => {
    const out = periodStartForInterval("weekly", now);
    expect(out.getTime()).toBe(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  });

  it("monthly = start of current month UTC", () => {
    const out = periodStartForInterval("monthly", now);
    expect(out.toISOString()).toBe("2026-05-01T00:00:00.000Z");
  });

  it("annual = start of current year UTC", () => {
    const out = periodStartForInterval("annual", now);
    expect(out.toISOString()).toBe("2026-01-01T00:00:00.000Z");
  });

  it("free = start of current month UTC", () => {
    const out = periodStartForInterval("free", now);
    expect(out.toISOString()).toBe("2026-05-01T00:00:00.000Z");
  });

  it("unknown interval falls into start-of-month bucket", () => {
    const out = periodStartForInterval("???", now);
    expect(out.toISOString()).toBe("2026-05-01T00:00:00.000Z");
  });
});

// ── checkRunGate ────────────────────────────────────────────────────────

describe("checkRunGate", () => {
  it("free user, 0 runs → allow", async () => {
    const { client, counted } = buildSupabaseStub({
      subscription: null,
      freePlan: FREE_PLAN,
      runCount: 0,
    });
    const out = (await checkRunGate(client, USER_ID, "seo-auditor")) as GateResult;
    expect(out.kind).toBe("allow");
    expect(out.plan_slug).toBe("free");
    expect(out.run_cap).toBe(1);
    expect(out.runs_used).toBe(0);
    expect(counted.userId).toBe(USER_ID);
    expect(counted.product).toBe("seo-auditor");
  });

  it("free user, 1 run → deny plan_cap_exceeded", async () => {
    const { client } = buildSupabaseStub({
      subscription: null,
      freePlan: FREE_PLAN,
      runCount: 1,
    });
    const out = await checkRunGate(client, USER_ID, "seo-auditor");
    expect(out.kind).toBe("deny");
    if (out.kind === "deny") {
      expect(out.reason).toBe("plan_cap_exceeded");
      expect(out.run_cap).toBe(1);
      expect(out.runs_used).toBe(1);
    }
  });

  it("expired subscription falls back to Free", async () => {
    const { client } = buildSupabaseStub({
      subscription: {
        status: "expired",
        plan_id: "some-id",
        plans: PRO_MONTHLY_PLAN,
      },
      freePlan: FREE_PLAN,
      runCount: 0,
    });
    const out = await checkRunGate(client, USER_ID, "seo-auditor");
    expect(out.kind).toBe("allow");
    expect(out.plan_slug).toBe("free");
    expect(out.run_cap).toBe(1);
  });

  it("paused subscription denies subscription_paused", async () => {
    const { client } = buildSupabaseStub({
      subscription: {
        status: "paused",
        plan_id: "id",
        plans: PRO_MONTHLY_PLAN,
      },
      freePlan: FREE_PLAN,
      runCount: 0,
    });
    const out = await checkRunGate(client, USER_ID, "seo-auditor");
    expect(out.kind).toBe("deny");
    if (out.kind === "deny") {
      expect(out.reason).toBe("subscription_paused");
    }
  });

  it("past_due subscription denies subscription_paused", async () => {
    const { client } = buildSupabaseStub({
      subscription: {
        status: "past_due",
        plan_id: "id",
        plans: PRO_MONTHLY_PLAN,
      },
      freePlan: FREE_PLAN,
      runCount: 0,
    });
    const out = await checkRunGate(client, USER_ID, "seo-auditor");
    expect(out.kind).toBe("deny");
    if (out.kind === "deny") {
      expect(out.reason).toBe("subscription_paused");
    }
  });

  it("Pro Monthly active under cap → allow", async () => {
    const { client } = buildSupabaseStub({
      subscription: { status: "active", plan_id: "id", plans: PRO_MONTHLY_PLAN },
      freePlan: FREE_PLAN,
      runCount: 5,
    });
    const out = await checkRunGate(client, USER_ID, "seo-auditor");
    expect(out.kind).toBe("allow");
    expect(out.plan_slug).toBe("pro_monthly");
    expect(out.run_cap).toBe(30);
    expect(out.runs_used).toBe(5);
  });

  it("Pro Monthly active at cap → deny", async () => {
    const { client } = buildSupabaseStub({
      subscription: { status: "active", plan_id: "id", plans: PRO_MONTHLY_PLAN },
      freePlan: FREE_PLAN,
      runCount: 30,
    });
    const out = await checkRunGate(client, USER_ID, "seo-auditor");
    expect(out.kind).toBe("deny");
    if (out.kind === "deny") {
      expect(out.reason).toBe("plan_cap_exceeded");
      expect(out.plan_slug).toBe("pro_monthly");
      expect(out.run_cap).toBe(30);
    }
  });

  it("Weekly at cap → deny", async () => {
    const { client, counted } = buildSupabaseStub({
      subscription: { status: "authenticated", plan_id: "id", plans: WEEKLY_PLAN },
      freePlan: FREE_PLAN,
      runCount: 20,
    });
    const out = await checkRunGate(client, USER_ID, "seo-auditor");
    expect(out.kind).toBe("deny");
    if (out.kind === "deny") {
      expect(out.reason).toBe("plan_cap_exceeded");
      expect(out.plan_slug).toBe("weekly");
    }
    // Weekly period_start should be ~7 days before now.
    const periodStart = new Date(counted.periodStart!);
    const deltaMs = Date.now() - periodStart.getTime();
    expect(deltaMs).toBeGreaterThan(6.95 * 24 * 60 * 60 * 1000);
    expect(deltaMs).toBeLessThan(7.05 * 24 * 60 * 60 * 1000);
  });

  it("Enterprise NULL cap → always allow", async () => {
    const { client } = buildSupabaseStub({
      subscription: { status: "active", plan_id: "id", plans: ENTERPRISE_PLAN },
      freePlan: FREE_PLAN,
      runCount: 99999,
    });
    const out = await checkRunGate(client, USER_ID, "seo-auditor");
    expect(out.kind).toBe("allow");
    expect(out.plan_slug).toBe("enterprise");
    expect(out.run_cap).toBeNull();
    expect(out.runs_used).toBe(0);
  });

  it("subscription with NULL plan falls back to Free", async () => {
    const { client } = buildSupabaseStub({
      subscription: { status: "active", plan_id: null, plans: null },
      freePlan: FREE_PLAN,
      runCount: 0,
    });
    const out = await checkRunGate(client, USER_ID, "seo-auditor");
    expect(out.kind).toBe("allow");
    expect(out.plan_slug).toBe("free");
    expect(out.run_cap).toBe(1);
  });

  it("warns and synthesises Free if seed missing", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { client } = buildSupabaseStub({
      subscription: null,
      // freePlan ignored — supabase returns null for the maybeSingle below.
      freePlan: { slug: "free", interval: "free", run_cap_per_month: 1 },
      runCount: 0,
    });
    // Override the plans branch to return null.
    const originalFrom = client.from.bind(client);
    client.from = (table: string) => {
      if (table === "plans") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({ data: null, error: null }),
            }),
          }),
        };
      }
      return originalFrom(table);
    };
    const out = await checkRunGate(client, USER_ID, "seo-auditor");
    expect(out.kind).toBe("allow");
    expect(out.plan_slug).toBe("free");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});
