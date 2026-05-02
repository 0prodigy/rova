// route.test.ts — unit tests for the Razorpay webhook handler.
//
// Phase 2 Slice 2g-billing / commit 2. Coverage:
//   - Signature verify: valid HMAC → 200; mismatch → 401.
//   - Idempotency: insert returns 23505 on the second delivery → 200
//     with idempotent_dedup:true and no business write.
//   - Per-event-type DB shape:
//       subscription.activated → status='active' + period start/end.
//       subscription.charged   → only current_period_end.
//       subscription.{paused,resumed,cancelled,halted,expired} → status.
//       payment.captured / payment.failed → no subscriptions write.
//
// Mocks: createServiceClient is replaced with a hand-rolled query
// builder that records every operation in a `calls` array — tests
// assert on shape rather than poking the real Supabase. The webhook
// secret is set via process.env so the route's getRazorpayWebhookSecret
// reads it directly (no module mock needed).

import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const WEBHOOK_SECRET = "test_secret_for_vitest";

// ── Mock the supabase service client BEFORE importing the route ──────────

type Call =
  | {
      kind: "insert";
      table: string;
      row: Record<string, unknown>;
      error: { code?: string; message?: string } | null;
    }
  | {
      kind: "update";
      table: string;
      patch: Record<string, unknown>;
      filter: { column: string; value: unknown };
      affected: number;
    };

type InsertOutcome =
  | { ok: true }
  | { code: string; message: string };

type SubsUpdateOutcome = {
  affected: number;
  error?: { message: string };
};

type Harness = {
  calls: Call[];
  // Per-test wiring:
  webhookInsert: (row: Record<string, unknown>) => InsertOutcome;
  subsUpdate: (
    patch: Record<string, unknown>,
    filter: { column: string; value: unknown },
  ) => SubsUpdateOutcome;
};

const harness: Harness = {
  calls: [],
  webhookInsert: () => ({ ok: true }),
  subsUpdate: () => ({ affected: 1 }),
};

vi.mock("@/lib/supabase", () => {
  return {
    createServiceClient: () => makeFakeClient(harness),
  };
});

function makeFakeClient(h: Harness) {
  return {
    from(table: string) {
      return {
        // INSERT path: route calls .from(t).insert(row) and awaits a
        // PostgrestSingleResponse-shaped { error } object.
        insert(row: Record<string, unknown>) {
          if (table === "webhook_event") {
            const outcome = h.webhookInsert(row);
            if ("ok" in outcome) {
              h.calls.push({ kind: "insert", table, row, error: null });
              return Promise.resolve({ data: null, error: null });
            }
            const err = { code: outcome.code, message: outcome.message };
            h.calls.push({ kind: "insert", table, row, error: err });
            return Promise.resolve({ data: null, error: err });
          }
          throw new Error(`unexpected insert into ${table}`);
        },
        // UPDATE path: route calls .from(t).update(patch).eq(col, val)
        // and either awaits or chains .select(). Return a thenable that
        // also exposes .eq + .select.
        update(patch: Record<string, unknown>) {
          // Webhook stamps processed_at on webhook_event with .update.eq()
          if (table === "webhook_event") {
            return {
              eq() {
                return Promise.resolve({ data: null, error: null });
              },
            };
          }
          if (table === "subscriptions") {
            return {
              eq(col: string, val: unknown) {
                const filter = { column: col, value: val };
                const eqChain = {
                  select() {
                    const outcome = h.subsUpdate(patch, filter);
                    h.calls.push({
                      kind: "update",
                      table,
                      patch,
                      filter,
                      affected: outcome.affected,
                    });
                    if (outcome.error) {
                      return Promise.resolve({
                        data: null,
                        error: outcome.error,
                      });
                    }
                    const data = Array.from({ length: outcome.affected }, (_, i) => ({
                      id: `row-${i}`,
                    }));
                    return Promise.resolve({ data, error: null });
                  },
                };
                return eqChain;
              },
            };
          }
          throw new Error(`unexpected update on ${table}`);
        },
      };
    },
  };
}

// ── Pull the route in AFTER the mock is registered ───────────────────────

import { POST, verifySignature } from "../route";

// ── Test helpers ─────────────────────────────────────────────────────────

function signBody(body: string, secret = WEBHOOK_SECRET): string {
  return crypto.createHmac("sha256", secret).update(body, "utf8").digest("hex");
}

function makeRequest(
  body: string,
  signature: string | null,
): Request {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (signature !== null) headers["x-razorpay-signature"] = signature;
  return new Request("http://localhost/api/razorpay/webhook", {
    method: "POST",
    headers,
    body,
  });
}

let counter = 0;
function nextEventId(): string {
  counter += 1;
  return `evt_test_${counter.toString().padStart(8, "0")}`;
}

function makeSubEvent(
  eventType: string,
  opts: {
    subId?: string;
    currentStart?: number | null;
    currentEnd?: number | null;
    eventId?: string;
  } = {},
): { body: string; eventId: string } {
  const eventId = opts.eventId ?? nextEventId();
  const event = {
    id: eventId,
    event: eventType,
    payload: {
      subscription: {
        entity: {
          id: opts.subId ?? "sub_test_001",
          current_start: opts.currentStart ?? null,
          current_end: opts.currentEnd ?? null,
        },
      },
    },
  };
  return { body: JSON.stringify(event), eventId };
}

function makePaymentEvent(
  eventType: string,
  opts: { paymentId?: string; eventId?: string } = {},
): { body: string; eventId: string } {
  const eventId = opts.eventId ?? nextEventId();
  const event = {
    id: eventId,
    event: eventType,
    payload: {
      payment: { entity: { id: opts.paymentId ?? "pay_test_001" } },
    },
  };
  return { body: JSON.stringify(event), eventId };
}

// ── Lifecycle ────────────────────────────────────────────────────────────

beforeEach(() => {
  process.env.RAZORPAY_MODE = "test";
  process.env.RAZORPAY_WEBHOOK_SECRET_TEST = WEBHOOK_SECRET;
  harness.calls = [];
  harness.webhookInsert = () => ({ ok: true });
  harness.subsUpdate = () => ({ affected: 1 });
});

afterEach(() => {
  delete process.env.RAZORPAY_MODE;
  delete process.env.RAZORPAY_WEBHOOK_SECRET_TEST;
});

// ── verifySignature unit ─────────────────────────────────────────────────

describe("verifySignature", () => {
  it("accepts a valid HMAC over the raw body", () => {
    const body = '{"hello":"world"}';
    const sig = signBody(body);
    expect(verifySignature(body, sig, WEBHOOK_SECRET)).toBe(true);
  });

  it("rejects an empty signature", () => {
    expect(verifySignature("body", "", WEBHOOK_SECRET)).toBe(false);
  });

  it("rejects on length mismatch without throwing", () => {
    expect(verifySignature("body", "deadbeef", WEBHOOK_SECRET)).toBe(false);
  });

  it("rejects when one byte is flipped", () => {
    const body = '{"a":1}';
    const sig = signBody(body);
    const flipped = sig.slice(0, -1) + (sig.endsWith("0") ? "1" : "0");
    expect(verifySignature(body, flipped, WEBHOOK_SECRET)).toBe(false);
  });
});

// ── Signature gate at the route ──────────────────────────────────────────

describe("POST /api/razorpay/webhook — signature gate", () => {
  it("returns 401 when signature is missing", async () => {
    const { body } = makeSubEvent("subscription.activated");
    const res = await POST(makeRequest(body, null) as never);
    expect(res.status).toBe(401);
    expect(harness.calls).toHaveLength(0);
  });

  it("returns 401 when signature is wrong", async () => {
    const { body } = makeSubEvent("subscription.activated");
    const res = await POST(makeRequest(body, "deadbeef") as never);
    expect(res.status).toBe(401);
    expect(harness.calls).toHaveLength(0);
  });

  it("returns 200 with a valid signature", async () => {
    const { body } = makeSubEvent("subscription.activated", {
      currentStart: 1_700_000_000,
      currentEnd: 1_702_500_000,
    });
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(200);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.ok).toBe(true);
    expect(json.idempotent_dedup).toBeUndefined();
  });
});

// ── Idempotency dedup ────────────────────────────────────────────────────

describe("POST /api/razorpay/webhook — idempotency", () => {
  it("dedups on UNIQUE(razorpay_event_id) collision (23505)", async () => {
    const { body } = makeSubEvent("subscription.activated");
    const sig = signBody(body);

    // First delivery succeeds.
    const res1 = await POST(makeRequest(body, sig) as never);
    expect(res1.status).toBe(200);
    const json1 = (await res1.json()) as Record<string, unknown>;
    expect(json1.idempotent_dedup).toBeUndefined();
    const insertsAfterFirst = harness.calls.filter((c) => c.kind === "insert").length;
    const updatesAfterFirst = harness.calls.filter(
      (c) => c.kind === "update" && c.table === "subscriptions",
    ).length;
    expect(insertsAfterFirst).toBe(1);
    expect(updatesAfterFirst).toBe(1);

    // Second delivery: same event_id → unique-violation surfaces.
    harness.webhookInsert = () => ({
      code: "23505",
      message:
        'duplicate key value violates unique constraint "webhook_event_razorpay_event_id_key"',
    });
    const res2 = await POST(makeRequest(body, sig) as never);
    expect(res2.status).toBe(200);
    const json2 = (await res2.json()) as Record<string, unknown>;
    expect(json2.idempotent_dedup).toBe(true);

    // No additional subscriptions UPDATE — idempotent skip happened
    // BEFORE the business write.
    const updatesAfterSecond = harness.calls.filter(
      (c) => c.kind === "update" && c.table === "subscriptions",
    ).length;
    expect(updatesAfterSecond).toBe(updatesAfterFirst);
  });

  it("returns 500 on a non-23505 insert error", async () => {
    harness.webhookInsert = () => ({
      code: "08006",
      message: "connection failure",
    });
    const { body } = makeSubEvent("subscription.activated");
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(500);
  });
});

// ── Malformed payload ────────────────────────────────────────────────────

describe("POST /api/razorpay/webhook — malformed payload", () => {
  it("returns 400 on invalid JSON (after sig passes)", async () => {
    const body = "not-json-{";
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(400);
  });

  it("returns 400 on missing event id", async () => {
    const body = JSON.stringify({ event: "subscription.activated", payload: {} });
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(400);
  });

  it("returns 400 on missing event type", async () => {
    const body = JSON.stringify({ id: "evt_x", payload: {} });
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(400);
  });
});

// ── Per-event DB shape ───────────────────────────────────────────────────

describe("POST /api/razorpay/webhook — subscription event side-effects", () => {
  it("subscription.activated writes status + period start/end", async () => {
    const start = 1_700_000_000;
    const end = 1_702_500_000;
    const { body } = makeSubEvent("subscription.activated", {
      subId: "sub_AAA",
      currentStart: start,
      currentEnd: end,
    });
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(200);

    const upd = harness.calls.find(
      (c) => c.kind === "update" && c.table === "subscriptions",
    );
    expect(upd).toBeDefined();
    if (!upd || upd.kind !== "update") throw new Error("unreachable");
    expect(upd.filter).toEqual({
      column: "razorpay_subscription_id",
      value: "sub_AAA",
    });
    expect(upd.patch).toEqual({
      status: "active",
      current_period_start: new Date(start * 1000).toISOString(),
      current_period_end: new Date(end * 1000).toISOString(),
    });
  });

  it("subscription.charged extends current_period_end only", async () => {
    const end = 1_705_000_000;
    const { body } = makeSubEvent("subscription.charged", {
      subId: "sub_BBB",
      currentEnd: end,
    });
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(200);

    const upd = harness.calls.find(
      (c) => c.kind === "update" && c.table === "subscriptions",
    );
    if (!upd || upd.kind !== "update") throw new Error("expected update");
    expect(upd.patch).toEqual({
      current_period_end: new Date(end * 1000).toISOString(),
    });
    // No status field — .charged must not clobber paused/halted.
    expect(upd.patch).not.toHaveProperty("status");
  });

  it.each([
    ["subscription.cancelled", "cancelled"],
    ["subscription.paused", "paused"],
    ["subscription.resumed", "active"],
    ["subscription.halted", "halted"],
    ["subscription.expired", "expired"],
  ])("%s sets status=%s", async (eventType, expectedStatus) => {
    const { body } = makeSubEvent(eventType, { subId: "sub_CCC" });
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(200);

    const upd = harness.calls.find(
      (c) => c.kind === "update" && c.table === "subscriptions",
    );
    if (!upd || upd.kind !== "update") throw new Error("expected update");
    expect(upd.patch).toEqual({ status: expectedStatus });
    expect(upd.filter.value).toBe("sub_CCC");
  });

  it("logs subscription_not_found on 0-row UPDATE and still 200s", async () => {
    harness.subsUpdate = () => ({ affected: 0 });
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { body } = makeSubEvent("subscription.activated", {
      subId: "sub_missing",
      currentStart: 1_700_000_000,
      currentEnd: 1_702_500_000,
    });
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(200);
    expect(
      warnSpy.mock.calls.some(
        (call) =>
          typeof call[0] === "string" &&
          call[0].includes("subscription_not_found"),
      ),
    ).toBe(true);
    warnSpy.mockRestore();
  });
});

describe("POST /api/razorpay/webhook — payment events", () => {
  it("payment.captured does not touch subscriptions", async () => {
    const { body } = makePaymentEvent("payment.captured", {
      paymentId: "pay_AAA",
    });
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(200);

    const subWrites = harness.calls.filter(
      (c) => c.kind === "update" && c.table === "subscriptions",
    );
    expect(subWrites).toHaveLength(0);
    // Still records the webhook_event row for replay protection.
    expect(
      harness.calls.filter(
        (c) => c.kind === "insert" && c.table === "webhook_event",
      ),
    ).toHaveLength(1);
  });

  it("payment.failed does not touch subscriptions", async () => {
    const { body } = makePaymentEvent("payment.failed", {
      paymentId: "pay_BBB",
    });
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(200);
    expect(
      harness.calls.filter(
        (c) => c.kind === "update" && c.table === "subscriptions",
      ),
    ).toHaveLength(0);
  });
});

describe("POST /api/razorpay/webhook — unknown event", () => {
  it("returns 200 and does not touch subscriptions", async () => {
    const event = {
      id: nextEventId(),
      event: "subscription.future_unknown",
      payload: {},
    };
    const body = JSON.stringify(event);
    const res = await POST(makeRequest(body, signBody(body)) as never);
    expect(res.status).toBe(200);
    expect(
      harness.calls.filter(
        (c) => c.kind === "update" && c.table === "subscriptions",
      ),
    ).toHaveLength(0);
  });
});
