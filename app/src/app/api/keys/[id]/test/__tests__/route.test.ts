// route.test.ts — tests for /api/keys/[id]/test (provider ping STUB).
//
// Phase 2 Slice 2g-billing / commit 3. The route currently writes
// last_test_status='ok' deterministically — covered by these tests.
// When the real provider ping lands (TODO(2g-followup)), expand to
// cover ok | failed branches.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type RpcCall = { fn: string; args: Record<string, unknown> };

const h = {
  user: { id: "user-1", email: "u@example.com" } as { id: string; email: string } | null,
  rpcCalls: [] as RpcCall[],
  rpcError: null as { message: string } | null,
};

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }),
}));

vi.mock("@/utils/supabase/server", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: h.user }, error: null }),
    },
  }),
}));

vi.mock("@/lib/supabase", () => ({
  createServiceClient: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      h.rpcCalls.push({ fn, args });
      return Promise.resolve({ data: null, error: h.rpcError });
    },
  }),
}));

import { POST } from "../route";

beforeEach(() => {
  h.user = { id: "user-1", email: "u@example.com" };
  h.rpcCalls = [];
  h.rpcError = null;
});

afterEach(() => {});

function req(): Request {
  return new Request("http://localhost/api/keys/key-1/test", {
    method: "POST",
  });
}

describe("POST /api/keys/[id]/test (stub)", () => {
  it("401 when anonymous", async () => {
    h.user = null;
    const res = await POST(req(), { params: Promise.resolve({ id: "key-1" }) });
    expect(res.status).toBe(401);
    expect(h.rpcCalls).toHaveLength(0);
  });

  it("200 — writes last_test_status='ok' via the SECURITY DEFINER RPC", async () => {
    const res = await POST(req(), { params: Promise.resolve({ id: "key-1" }) });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { ok: boolean; stub: boolean };
    expect(json.ok).toBe(true);
    expect(json.stub).toBe(true);

    expect(h.rpcCalls).toHaveLength(1);
    expect(h.rpcCalls[0].fn).toBe("update_user_llm_key_test_status");
    expect(h.rpcCalls[0].args).toEqual({
      p_id: "key-1",
      p_user: "user-1",
      p_status: "ok",
    });
  });

  it("400 when id is empty", async () => {
    const res = await POST(req(), { params: Promise.resolve({ id: "" }) });
    expect(res.status).toBe(400);
    expect(h.rpcCalls).toHaveLength(0);
  });

  it("500 when RPC returns error", async () => {
    h.rpcError = { message: "rpc broke" };
    const res = await POST(req(), { params: Promise.resolve({ id: "key-1" }) });
    expect(res.status).toBe(500);
  });
});
