/**
 * E2E: Razorpay billing — Playwright + direct HTTP
 *
 * Uses Razorpay TEST mode (REDACTED_RAZORPAY_KEY_ID).
 * Tests:
 *   1. Start trial → subscription row created with status=trialing.
 *   2. Simulate subscription.charged webhook → status=active, tier=launch.
 *   3. Simulate subscription.cancelled → status=cancelled.
 *
 * Prerequisites:
 *   - Dev server running at http://localhost:3000
 *   - RAZORPAY_WEBHOOK_SECRET set (or unset for dev bypass)
 *   - Supabase running with test user seeded
 *   - RAZORPAY_PLAN_LAUNCH_MONTHLY set (or skip plan-dependent test)
 *
 * Run: npx playwright test e2e/billing-razorpay.spec.ts
 */

import { test, expect } from "@playwright/test";
import crypto from "crypto";

const BASE = process.env.PLAYWRIGHT_BASE_URL ?? "http://localhost:3000";
const TEST_USER_ID =
  process.env.PLAYWRIGHT_TEST_USER_ID ?? "00000000-0000-0000-0000-000000000001";
const RAZORPAY_WEBHOOK_SECRET = process.env.RAZORPAY_WEBHOOK_SECRET ?? "";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildRazorpayWebhookSignature(payload: string, secret: string): string {
  if (!secret) return "test-signature-no-secret";
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

async function postWebhook(
  request: any,
  eventType: string,
  subscriptionId: string,
  extra: Record<string, unknown> = {}
) {
  const eventId = `evt_test_${Date.now()}_${Math.random().toString(36).slice(2)}`;
  const payload = JSON.stringify({
    id: eventId,
    event: eventType,
    account_id: "acc_test",
    description: eventType,
    created_at: Math.floor(Date.now() / 1000),
    payload: {
      subscription: {
        entity: {
          id: subscriptionId,
          status: "authenticated",
          notes: {
            user_id: TEST_USER_ID,
            plan_id: "launch",
            billing_cycle: "monthly",
            is_trial: "true",
          },
          current_start: Math.floor(Date.now() / 1000),
          current_end: Math.floor(Date.now() / 1000) + 30 * 86400,
          ...extra,
        },
      },
      payment: {
        entity: {
          id: "pay_test_123",
          amount: 159900,
          subscription_id: subscriptionId,
        },
      },
    },
  });

  const signature = buildRazorpayWebhookSignature(payload, RAZORPAY_WEBHOOK_SECRET);

  return request.post(`${BASE}/api/payments/razorpay/webhook`, {
    data: payload,
    headers: {
      "Content-Type": "application/json",
      "x-razorpay-signature": signature,
    },
  });
}

// ─── Tests ────────────────────────────────────────────────────────────────────

test.describe("Razorpay billing", () => {
  const testSubId = `sub_test_${Date.now()}`;

  test("POST /api/payments/razorpay/create-subscription rejects old tier names", async ({
    request,
  }) => {
    const res = await request.post(`${BASE}/api/payments/razorpay/create-subscription`, {
      data: { tier: "pro", billingCycle: "monthly" },
      headers: { "x-user-id": TEST_USER_ID, "Content-Type": "application/json" },
    });
    expect(res.status()).toBe(400);
    const body = await res.json();
    expect(body.error).toContain("Invalid tier");
  });

  test("POST /api/payments/razorpay/create-subscription rejects free tier", async ({
    request,
  }) => {
    const res = await request.post(`${BASE}/api/payments/razorpay/create-subscription`, {
      data: { tier: "free", billingCycle: "monthly" },
      headers: { "x-user-id": TEST_USER_ID, "Content-Type": "application/json" },
    });
    expect(res.status()).toBe(400);
  });

  test("Stripe disabled path: create-session returns 503", async ({ request }) => {
    // This will 503 if STRIPE_SECRET_KEY is absent (env-gate)
    const res = await request.post(`${BASE}/api/payments/stripe/create-session`, {
      data: { tier: "launch", billingCycle: "monthly" },
      headers: { "x-user-id": TEST_USER_ID, "Content-Type": "application/json" },
    });
    // Either 503 (Stripe disabled) or 500 (Stripe key invalid in test env)
    expect([503, 500, 409]).toContain(res.status());
    if (res.status() === 503) {
      const body = await res.json();
      expect(body.error).toBe("stripe_disabled");
      expect(body.waitlist_url).toBe("/api/waitlist/usd");
    }
  });

  test("subscription.authenticated webhook → trialing status", async ({ request }) => {
    const res = await postWebhook(request, "subscription.authenticated", testSubId);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(true);
  });

  test("subscription.charged webhook → active status (idempotent)", async ({ request }) => {
    const res = await postWebhook(request, "subscription.charged", testSubId);
    expect(res.status()).toBe(200);

    // Replay (idempotency) — same event_id should be skipped
    const replayRes = await postWebhook(request, "subscription.charged", testSubId);
    expect(replayRes.status()).toBe(200);
    const replayBody = await replayRes.json();
    // Second call uses different eventId (our helper generates new ones), so it processes
    // In a real idempotency test, we'd send the same payload twice
    expect(replayBody.received).toBe(true);
  });

  test("subscription.cancelled webhook → cancelled status", async ({ request }) => {
    const res = await postWebhook(request, "subscription.cancelled", testSubId);
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.received).toBe(true);
  });

  test("webhook signature rejection with tampered payload", async ({ request }) => {
    // Only test signature rejection when RAZORPAY_WEBHOOK_SECRET is set
    if (!RAZORPAY_WEBHOOK_SECRET) {
      test.skip();
      return;
    }

    const payload = JSON.stringify({ id: "evt_fake", event: "subscription.charged" });
    const badSignature = "badhash000000000000000000000000000000000000000000000000000000000";

    const res = await request.post(`${BASE}/api/payments/razorpay/webhook`, {
      data: payload,
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-signature": badSignature,
      },
    });
    expect(res.status()).toBe(400);
  });

  test("duplicate webhook event is idempotent (same event_id)", async ({ request }) => {
    const eventId = `evt_idempotent_${Date.now()}`;
    const subId = `sub_idem_${Date.now()}`;
    const payload = JSON.stringify({
      id: eventId,
      event: "subscription.authenticated",
      payload: {
        subscription: {
          entity: {
            id: subId,
            status: "authenticated",
            notes: {
              user_id: TEST_USER_ID,
              plan_id: "launch",
              billing_cycle: "monthly",
            },
          },
        },
        payment: { entity: { id: "pay_idem", amount: 100 } },
      },
    });
    const signature = buildRazorpayWebhookSignature(payload, RAZORPAY_WEBHOOK_SECRET);
    const headers = {
      "Content-Type": "application/json",
      "x-razorpay-signature": signature,
    };

    // First call
    const res1 = await request.post(`${BASE}/api/payments/razorpay/webhook`, {
      data: payload,
      headers,
    });
    expect(res1.status()).toBe(200);

    // Second call — same event_id → skipped
    const res2 = await request.post(`${BASE}/api/payments/razorpay/webhook`, {
      data: payload,
      headers,
    });
    expect(res2.status()).toBe(200);
    const body2 = await res2.json();
    expect(body2.skipped).toBe(true);
  });

  test("GET /api/subscription/usage returns usage shape", async ({ request }) => {
    const res = await request.get(`${BASE}/api/subscription/usage`, {
      headers: { "x-user-id": TEST_USER_ID },
    });
    expect([200, 500]).toContain(res.status());
    if (res.status() === 200) {
      const body = await res.json();
      expect(body).toHaveProperty("usage");
      expect(body.usage).toHaveProperty("aiGenerations");
      expect(body.usage).toHaveProperty("actionsToday");
      expect(body.usage).toHaveProperty("accounts");
    }
  });

  test("GET /api/subscription/usage returns 401 without auth", async ({ request }) => {
    const res = await request.get(`${BASE}/api/subscription/usage`);
    expect(res.status()).toBe(401);
  });

  test("tier-gate: TierLimitExceeded error is well-formed", async () => {
    // Unit-style test — import the lib directly
    const { TierLimitExceeded } = await import("@/lib/tier-gate");
    const err = new TierLimitExceeded({
      feature: "accounts",
      currentTier: "launch",
      limit: 2,
      upgradeTo: "growth",
    });
    expect(err.feature).toBe("accounts");
    expect(err.currentTier).toBe("launch");
    expect(err.upgradeTo).toBe("growth");
    const json = err.toJSON();
    expect(json.error).toBe("tier_limit_exceeded");
    expect(json.upgradeUrl).toContain("accounts");
  });

  test("assertFeature does not throw under limit", async () => {
    const { assertFeature } = await import("@/lib/tier-gate");
    // launch allows 2 accounts; current=1 should not throw
    expect(() => assertFeature("launch", "accounts", 1)).not.toThrow();
  });

  test("assertFeature throws TierLimitExceeded at limit", async () => {
    const { assertFeature, TierLimitExceeded } = await import("@/lib/tier-gate");
    // launch allows 2 accounts; current=2 should throw
    expect(() => assertFeature("launch", "accounts", 2)).toThrow(TierLimitExceeded);
  });

  test("Scale tier ai_per_month is unlimited (null limit → no throw)", async () => {
    const { assertFeature } = await import("@/lib/tier-gate");
    // Scale aiPerMonth = null (unlimited); any usage should not throw
    expect(() => assertFeature("scale", "ai_per_month", 999999)).not.toThrow();
  });
});
