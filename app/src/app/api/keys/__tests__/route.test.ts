// route.test.ts — tests for /api/keys POST + DELETE.
//
// Phase 2 Slice 2g-billing / commit 3.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ── Test harness state ───────────────────────────────────────────────────

type RpcCall = { fn: string; args: Record<string, unknown> };
type DeleteCall = { table: string; id: string };

type Harness = {
  user: { id: string; email: string } | null;
  rpcCalls: RpcCall[];
  rpcResult: { data: unknown; error: { message: string } | null };
  deleteCalls: DeleteCall[];
  deleteResult: { error: { message: string } | null };
};

const h: Harness = {
  user: { id: "user-1", email: "u@example.com" },
  rpcCalls: [],
  rpcResult: { data: "new-key-id", error: null },
  deleteCalls: [],
  deleteResult: { error: null },
};

// ── Mock supabase clients BEFORE importing the route ─────────────────────

vi.mock("next/headers", () => ({
  cookies: async () => ({ getAll: () => [], get: () => undefined, set: () => undefined }),
}));

vi.mock("@/utils/supabase/server", () => ({
  createClient: () => ({
    auth: {
      getUser: async () => ({ data: { user: h.user }, error: null }),
    },
    from: (table: string) => ({
      delete: () => ({
        eq: (_col: string, val: string) => {
          h.deleteCalls.push({ table, id: val });
          return Promise.resolve(h.deleteResult);
        },
      }),
    }),
  }),
}));

vi.mock("@/lib/supabase", () => ({
  createServiceClient: () => ({
    rpc: (fn: string, args: Record<string, unknown>) => {
      h.rpcCalls.push({ fn, args });
      return Promise.resolve(h.rpcResult);
    },
  }),
}));

// Pull route AFTER the mocks register.
import { POST, fingerprint } from "../route";
import { DELETE } from "../[id]/route";

// ── Helpers ──────────────────────────────────────────────────────────────

function postReq(body: unknown): Request {
  return new Request("http://localhost/api/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function deleteReq(): Request {
  return new Request("http://localhost/api/keys/key-xyz", { method: "DELETE" });
}

// ── Lifecycle ────────────────────────────────────────────────────────────

beforeEach(() => {
  process.env.BYOK_CRYPT_KEY = "test_crypt_key";
  h.user = { id: "user-1", email: "u@example.com" };
  h.rpcCalls = [];
  h.rpcResult = { data: "new-key-id", error: null };
  h.deleteCalls = [];
  h.deleteResult = { error: null };
});

afterEach(() => {
  delete process.env.BYOK_CRYPT_KEY;
});

// ── fingerprint helper ───────────────────────────────────────────────────

describe("fingerprint", () => {
  it("returns 16 lowercase hex chars", () => {
    const f = fingerprint("sk-test-abc123");
    expect(f).toHaveLength(16);
    expect(f).toMatch(/^[0-9a-f]{16}$/);
  });
  it("is deterministic for the same input", () => {
    expect(fingerprint("xyz")).toBe(fingerprint("xyz"));
  });
  it("differs for different inputs", () => {
    expect(fingerprint("a")).not.toBe(fingerprint("b"));
  });
});

// ── POST ─────────────────────────────────────────────────────────────────

describe("POST /api/keys", () => {
  it("401 when anonymous", async () => {
    h.user = null;
    const res = await POST(postReq({ provider: "openai", api_key: "x" }) as never);
    expect(res.status).toBe(401);
    expect(h.rpcCalls).toHaveLength(0);
  });

  it("400 when provider is missing or unknown", async () => {
    const r1 = await POST(postReq({ api_key: "x" }) as never);
    expect(r1.status).toBe(400);
    const r2 = await POST(postReq({ provider: "claude", api_key: "x" }) as never);
    expect(r2.status).toBe(400);
    expect(h.rpcCalls).toHaveLength(0);
  });

  it("400 when api_key is missing", async () => {
    const res = await POST(postReq({ provider: "openai" }) as never);
    expect(res.status).toBe(400);
  });

  it("500 when BYOK_CRYPT_KEY env is missing", async () => {
    delete process.env.BYOK_CRYPT_KEY;
    const res = await POST(
      postReq({ provider: "openai", api_key: "sk-x" }) as never,
    );
    expect(res.status).toBe(500);
    expect(h.rpcCalls).toHaveLength(0);
  });

  it("200 happy path — RPC called with correct args", async () => {
    const res = await POST(
      postReq({
        provider: "anthropic",
        api_key: "sk-ant-test-abc",
        label: "primary",
        daily_usd_cap: 10,
      }) as never,
    );
    expect(res.status).toBe(200);
    const json = (await res.json()) as { id: string };
    expect(json.id).toBe("new-key-id");

    expect(h.rpcCalls).toHaveLength(1);
    const call = h.rpcCalls[0];
    expect(call.fn).toBe("add_user_llm_key");
    expect(call.args.p_user).toBe("user-1");
    expect(call.args.p_provider).toBe("anthropic");
    expect(call.args.p_key).toBe("sk-ant-test-abc");
    expect(call.args.p_fingerprint).toBe(fingerprint("sk-ant-test-abc"));
    expect(call.args.p_cap).toBe(10);
    expect(call.args.p_label).toBe("primary");
    expect(call.args.p_crypt_key).toBe("test_crypt_key");
  });

  it("defaults daily_usd_cap when not provided", async () => {
    await POST(postReq({ provider: "openai", api_key: "sk-x" }) as never);
    expect(h.rpcCalls[0].args.p_cap).toBe(5);
  });

  it("nulls label when missing or empty string", async () => {
    await POST(postReq({ provider: "openai", api_key: "sk-x", label: "" }) as never);
    expect(h.rpcCalls[0].args.p_label).toBeNull();
  });

  it("propagates RPC errors as 500", async () => {
    h.rpcResult = { data: null, error: { message: "rpc broke" } };
    const res = await POST(
      postReq({ provider: "openai", api_key: "sk-x" }) as never,
    );
    expect(res.status).toBe(500);
  });
});

// ── DELETE ───────────────────────────────────────────────────────────────

describe("DELETE /api/keys/[id]", () => {
  it("401 when anonymous", async () => {
    h.user = null;
    const res = await DELETE(deleteReq(), {
      params: Promise.resolve({ id: "key-xyz" }),
    });
    expect(res.status).toBe(401);
    expect(h.deleteCalls).toHaveLength(0);
  });

  it("200 happy path — delete keyed on id", async () => {
    const res = await DELETE(deleteReq(), {
      params: Promise.resolve({ id: "key-xyz" }),
    });
    expect(res.status).toBe(200);
    expect(h.deleteCalls).toEqual([{ table: "user_llm_keys", id: "key-xyz" }]);
  });

  it("400 when id is empty", async () => {
    const res = await DELETE(deleteReq(), {
      params: Promise.resolve({ id: "" }),
    });
    expect(res.status).toBe(400);
    expect(h.deleteCalls).toHaveLength(0);
  });

  it("500 when supabase delete returns error", async () => {
    h.deleteResult = { error: { message: "db broke" } };
    const res = await DELETE(deleteReq(), {
      params: Promise.resolve({ id: "key-xyz" }),
    });
    expect(res.status).toBe(500);
  });
});
