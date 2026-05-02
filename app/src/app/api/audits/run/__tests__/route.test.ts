// route.test.ts — tests for POST /api/audits/run.
//
// Phase 2 Slice 2g-billing / commit 4. The route gained a RunGate
// plan-cap check between auth/thread-verify and dispatch. These tests
// mock `@/lib/run-gate` at the module boundary so we can swap allow/
// deny per-test, and assert dispatch is invoked iff the gate allowed.
// See run-gate.test.ts for the gate's own internals coverage.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GateResult } from "@/lib/run-gate";

// ── Test harness state ───────────────────────────────────────────────────

type ThreadRow = { id: string; user_id: string; goal_id: string } | null;

type Harness = {
  user: { id: string; email: string } | null;
  thread: ThreadRow;
  threadError: { message: string } | null;
  gateResult: GateResult;
  dispatchCalls: Array<Record<string, unknown>>;
};

const VALID_GOAL_ID = "11111111-1111-1111-1111-111111111111";
const VALID_THREAD_ID = "22222222-2222-2222-2222-222222222222";

const h: Harness = {
  user: { id: "33333333-3333-3333-3333-333333333333", email: "u@example.com" },
  thread: {
    id: VALID_THREAD_ID,
    user_id: "33333333-3333-3333-3333-333333333333",
    goal_id: VALID_GOAL_ID,
  },
  threadError: null,
  gateResult: {
    kind: "allow",
    plan_slug: "free",
    runs_used: 0,
    run_cap: 1,
    period_start: "2026-05-01T00:00:00.000Z",
  },
  dispatchCalls: [],
};

// ── Module mocks BEFORE importing the route ──────────────────────────────

vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => [],
    get: () => undefined,
    set: () => undefined,
  }),
}));

vi.mock("@/utils/supabase/server", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: h.user }, error: null }),
    },
    from: (table: string) => {
      if (table === "chat_thread") {
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: h.thread,
                error: h.threadError,
              }),
            }),
          }),
        };
      }
      throw new Error(`unexpected supabase.from('${table}')`);
    },
  }),
}));

vi.mock("@/lib/run-gate", () => ({
  checkRunGate: async () => h.gateResult,
}));

vi.mock("@/lib/seo-audit-dispatch", () => ({
  dispatchSeoAudit: (input: Record<string, unknown>) => {
    h.dispatchCalls.push(input);
    return { pid: 4242 };
  },
}));

// Pull the route AFTER the mocks register.
import { POST } from "../route";

// ── Helpers ──────────────────────────────────────────────────────────────

function postReq(body: Record<string, unknown>): Request {
  return new Request("http://localhost/api/audits/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function happyBody(): Record<string, unknown> {
  return {
    goal_id: VALID_GOAL_ID,
    thread_id: VALID_THREAD_ID,
    start_url: "https://example.com",
    max_pages: 10,
  };
}

// ── Lifecycle ────────────────────────────────────────────────────────────

beforeEach(() => {
  h.user = { id: "33333333-3333-3333-3333-333333333333", email: "u@example.com" };
  h.thread = {
    id: VALID_THREAD_ID,
    user_id: "33333333-3333-3333-3333-333333333333",
    goal_id: VALID_GOAL_ID,
  };
  h.threadError = null;
  h.gateResult = {
    kind: "allow",
    plan_slug: "free",
    runs_used: 0,
    run_cap: 1,
    period_start: "2026-05-01T00:00:00.000Z",
  };
  h.dispatchCalls = [];
});

afterEach(() => {
  // No env to scrub; harness is fully reset in beforeEach.
});

// ── Happy path ───────────────────────────────────────────────────────────

describe("POST /api/audits/run — gate allow", () => {
  it("dispatches when gate allows", async () => {
    const res = await POST(postReq(happyBody()) as never);
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; dispatched: { pid: number } };
    expect(json.ok).toBe(true);
    expect(json.dispatched.pid).toBe(4242);
    expect(h.dispatchCalls).toHaveLength(1);
    expect(h.dispatchCalls[0].goalId).toBe(VALID_GOAL_ID);
  });
});

// ── Gate denials ────────────────────────────────────────────────────────

describe("POST /api/audits/run — gate deny (plan_cap_exceeded)", () => {
  beforeEach(() => {
    h.gateResult = {
      kind: "deny",
      reason: "plan_cap_exceeded",
      plan_slug: "free",
      runs_used: 1,
      run_cap: 1,
      period_start: "2026-05-01T00:00:00.000Z",
    };
  });

  it("returns 402 and does NOT dispatch", async () => {
    const res = await POST(postReq(happyBody()) as never);
    expect(res.status).toBe(402);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.error).toBe("plan_cap_exceeded");
    expect(json.upgrade_url).toBe("/settings#plans");
    expect(json.plan).toBe("free");
    expect(json.runs_used).toBe(1);
    expect(json.run_cap).toBe(1);
    expect(h.dispatchCalls).toHaveLength(0);
  });
});

describe("POST /api/audits/run — gate deny (subscription_paused)", () => {
  beforeEach(() => {
    h.gateResult = {
      kind: "deny",
      reason: "subscription_paused",
      plan_slug: "pro_monthly",
      runs_used: 4,
      run_cap: 30,
      period_start: "2026-05-01T00:00:00.000Z",
    };
  });

  it("returns 402 and does NOT dispatch", async () => {
    const res = await POST(postReq(happyBody()) as never);
    expect(res.status).toBe(402);
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.error).toBe("subscription_paused");
    expect(h.dispatchCalls).toHaveLength(0);
  });
});

// ── Unauthorized / validation paths still gated ─────────────────────────

describe("POST /api/audits/run — pre-gate guards still apply", () => {
  it("401 anonymous never reaches gate or dispatch", async () => {
    h.user = null;
    const res = await POST(postReq(happyBody()) as never);
    expect(res.status).toBe(401);
    expect(h.dispatchCalls).toHaveLength(0);
  });

  it("400 invalid goal_id never reaches gate or dispatch", async () => {
    const res = await POST(
      postReq({ ...happyBody(), goal_id: "not-a-uuid" }) as never,
    );
    expect(res.status).toBe(400);
    expect(h.dispatchCalls).toHaveLength(0);
  });

  it("403 thread mismatch never reaches gate or dispatch", async () => {
    h.thread = {
      id: VALID_THREAD_ID,
      user_id: "different-user",
      goal_id: VALID_GOAL_ID,
    };
    const res = await POST(postReq(happyBody()) as never);
    expect(res.status).toBe(403);
    expect(h.dispatchCalls).toHaveLength(0);
  });
});
