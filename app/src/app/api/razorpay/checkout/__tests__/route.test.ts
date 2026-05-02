// route.test.ts — tests for POST /api/razorpay/checkout.
//
// Phase 2 Slice 2g-billing / commit 3. Coverage:
//   - 401 anon, 400 missing/unknown/free/enterprise plan_slug.
//   - pro_monthly → subscriptions.create + UPSERT subscriptions row +
//     return short_url.
//   - pro_annual → same as pro_monthly with the right plan_id.
//   - weekly    → orders.create + return checkout_url stub.
//   - razorpay create errors → 502.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ── Harness ──────────────────────────────────────────────────────────────

type SubsCreateCall = {
  plan_id: string;
  total_count: number;
  customer_notify: number;
};
type OrdersCreateCall = {
  amount: number;
  currency: string;
  notes?: Record<string, unknown>;
};
type SubsUpsertCall = {
  row: Record<string, unknown>;
  options: Record<string, unknown> | undefined;
};

const h = {
  user: { id: "user-1", email: "u@example.com" } as { id: string; email: string } | null,
  // Plans table backing data
  plans: [
    {
      id: "plan-pro-monthly",
      slug: "pro_monthly",
      amount_inr: 1499,
      amount_usd: 1900,
      razorpay_plan_id_test: "rp_plan_pro_monthly",
      razorpay_plan_id_live: null,
      feature_flags: { tier: "pro" },
    },
    {
      id: "plan-pro-annual",
      slug: "pro_annual",
      amount_inr: 14999,
      amount_usd: 18900,
      razorpay_plan_id_test: "rp_plan_pro_annual",
      razorpay_plan_id_live: null,
      feature_flags: { tier: "pro" },
    },
    {
      id: "plan-weekly",
      slug: "weekly",
      amount_inr: 399,
      amount_usd: 499,
      razorpay_plan_id_test: "rp_plan_weekly",
      razorpay_plan_id_live: null,
      feature_flags: { tier: "weekly", razorpay_kind: "order" },
    },
    {
      id: "plan-free",
      slug: "free",
      amount_inr: 0,
      amount_usd: 0,
      razorpay_plan_id_test: null,
      razorpay_plan_id_live: null,
      feature_flags: { tier: "free" },
    },
    {
      id: "plan-enterprise",
      slug: "enterprise",
      amount_inr: null,
      amount_usd: null,
      razorpay_plan_id_test: null,
      razorpay_plan_id_live: null,
      feature_flags: { tier: "enterprise", contact_sales: true },
    },
  ] as Array<Record<string, unknown>>,
  subsUpsert: [] as SubsUpsertCall[],
  subsUpsertError: null as { message: string } | null,
  subsCreateCalls: [] as SubsCreateCall[],
  ordersCreateCalls: [] as OrdersCreateCall[],
  subsCreateThrows: null as Error | null,
  ordersCreateThrows: null as Error | null,
  orderShortUrl: undefined as string | undefined,
};

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }),
}));

vi.mock("@/utils/supabase/server", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: h.user }, error: null }) },
  }),
}));

vi.mock("@/lib/supabase", () => ({
  createServiceClient: () => ({
    from(table: string) {
      if (table === "plans") {
        return {
          select() {
            return {
              eq(_col: string, val: string) {
                return {
                  maybeSingle: () => {
                    const row = h.plans.find((p) => p.slug === val) ?? null;
                    return Promise.resolve({ data: row, error: null });
                  },
                };
              },
            };
          },
        };
      }
      if (table === "subscriptions") {
        return {
          upsert(row: Record<string, unknown>, options?: Record<string, unknown>) {
            h.subsUpsert.push({ row, options });
            return {
              select() {
                if (h.subsUpsertError) {
                  return Promise.resolve({ data: null, error: h.subsUpsertError });
                }
                return Promise.resolve({ data: [{ id: "sub-row-1" }], error: null });
              },
            };
          },
        };
      }
      throw new Error(`unexpected table ${table}`);
    },
  }),
}));

vi.mock("@/lib/razorpay", () => ({
  getRazorpayClient: () => ({
    subscriptions: {
      create: async (req: SubsCreateCall) => {
        if (h.subsCreateThrows) throw h.subsCreateThrows;
        h.subsCreateCalls.push(req);
        return {
          id: `sub_${req.plan_id}`,
          short_url: `https://rzp.io/test/${req.plan_id}`,
          status: "created",
        };
      },
    },
    orders: {
      create: async (req: OrdersCreateCall) => {
        if (h.ordersCreateThrows) throw h.ordersCreateThrows;
        h.ordersCreateCalls.push(req);
        const out: { id: string; short_url?: string } = {
          id: "order_test_001",
        };
        if (h.orderShortUrl) out.short_url = h.orderShortUrl;
        return out;
      },
    },
  }),
  pickPlanRazorpayId: (plan: { razorpay_plan_id_test?: string | null }) => {
    if (!plan.razorpay_plan_id_test) {
      throw new Error("plan has no razorpay_plan_id_test");
    }
    return plan.razorpay_plan_id_test;
  },
}));

import { POST } from "../route";

// ── Helpers ──────────────────────────────────────────────────────────────

function req(body: unknown): Request {
  return new Request("http://localhost/api/razorpay/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  h.user = { id: "user-1", email: "u@example.com" };
  h.subsUpsert = [];
  h.subsUpsertError = null;
  h.subsCreateCalls = [];
  h.ordersCreateCalls = [];
  h.subsCreateThrows = null;
  h.ordersCreateThrows = null;
  h.orderShortUrl = undefined;
});

afterEach(() => {});

// ── Tests ────────────────────────────────────────────────────────────────

describe("POST /api/razorpay/checkout", () => {
  it("401 when anonymous", async () => {
    h.user = null;
    const res = await POST(req({ plan_slug: "pro_monthly" }) as never);
    expect(res.status).toBe(401);
    expect(h.subsCreateCalls).toHaveLength(0);
  });

  it("400 when plan_slug missing", async () => {
    const res = await POST(req({}) as never);
    expect(res.status).toBe(400);
  });

  it("400 for free", async () => {
    const res = await POST(req({ plan_slug: "free" }) as never);
    expect(res.status).toBe(400);
    expect(h.subsCreateCalls).toHaveLength(0);
    expect(h.ordersCreateCalls).toHaveLength(0);
  });

  it("400 for enterprise", async () => {
    const res = await POST(req({ plan_slug: "enterprise" }) as never);
    expect(res.status).toBe(400);
  });

  it("400 for unknown slug", async () => {
    const res = await POST(req({ plan_slug: "nonexistent" }) as never);
    expect(res.status).toBe(400);
  });

  it("pro_monthly → returns short_url + UPSERTs subscriptions row", async () => {
    const res = await POST(req({ plan_slug: "pro_monthly" }) as never);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      checkout_url: string;
      subscription_id: string;
    };
    expect(json.checkout_url).toBe("https://rzp.io/test/rp_plan_pro_monthly");
    expect(json.subscription_id).toBe("sub_rp_plan_pro_monthly");

    expect(h.subsCreateCalls).toHaveLength(1);
    expect(h.subsCreateCalls[0]).toMatchObject({
      plan_id: "rp_plan_pro_monthly",
      total_count: 12,
      customer_notify: 1,
    });
    expect(h.subsUpsert).toHaveLength(1);
    expect(h.subsUpsert[0].row).toMatchObject({
      user_id: "user-1",
      razorpay_subscription_id: "sub_rp_plan_pro_monthly",
      plan_id: "plan-pro-monthly",
      status: "authenticated",
    });
    expect(h.subsUpsert[0].options).toMatchObject({ onConflict: "user_id" });
  });

  it("pro_annual → routes through subscriptions.create with the annual plan id", async () => {
    const res = await POST(req({ plan_slug: "pro_annual" }) as never);
    expect(res.status).toBe(200);
    expect(h.subsCreateCalls[0].plan_id).toBe("rp_plan_pro_annual");
    expect(h.subsUpsert[0].row).toMatchObject({
      plan_id: "plan-pro-annual",
    });
  });

  it("weekly → orders.create with paise amount + returns checkout_url", async () => {
    const res = await POST(req({ plan_slug: "weekly" }) as never);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      checkout_url: string;
      order_id: string;
      stub_reason?: string;
    };
    expect(h.ordersCreateCalls).toHaveLength(1);
    expect(h.ordersCreateCalls[0]).toMatchObject({
      amount: 39900, // 399 INR * 100 paise
      currency: "INR",
    });
    expect(json.order_id).toBe("order_test_001");
    // Without short_url Razorpay returns a stub.
    expect(json.checkout_url).toContain("order_test_001");
    expect(json.stub_reason).toBeDefined();
    // Subscriptions table is NOT touched for weekly.
    expect(h.subsUpsert).toHaveLength(0);
  });

  it("weekly with short_url returned uses short_url and omits stub_reason", async () => {
    h.orderShortUrl = "https://rzp.io/test/order_short";
    const res = await POST(req({ plan_slug: "weekly" }) as never);
    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      checkout_url: string;
      stub_reason?: string;
    };
    expect(json.checkout_url).toBe("https://rzp.io/test/order_short");
    expect(json.stub_reason).toBeUndefined();
  });

  it("502 when subscriptions.create throws", async () => {
    h.subsCreateThrows = new Error("razorpay sandbox blocked");
    const res = await POST(req({ plan_slug: "pro_monthly" }) as never);
    expect(res.status).toBe(502);
    // No DB write because the create errored before upsert.
    expect(h.subsUpsert).toHaveLength(0);
  });

  it("502 when orders.create throws", async () => {
    h.ordersCreateThrows = new Error("razorpay sandbox blocked");
    const res = await POST(req({ plan_slug: "weekly" }) as never);
    expect(res.status).toBe(502);
  });

  it("500 when subscriptions UPSERT fails", async () => {
    h.subsUpsertError = { message: "row-level security violation" };
    const res = await POST(req({ plan_slug: "pro_monthly" }) as never);
    expect(res.status).toBe(500);
    // Razorpay call already happened — surfaced for log inspection.
    expect(h.subsCreateCalls).toHaveLength(1);
  });
});
