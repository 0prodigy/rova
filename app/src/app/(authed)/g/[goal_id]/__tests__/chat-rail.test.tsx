// @vitest-environment jsdom
//
// chat-rail.test.tsx — unit tests for the chat rail and realtime hook.

// Tell React 19's `act` API we're in a test environment so it doesn't
// emit "current testing environment is not configured to support act"
// warnings on every state update. Must be set before importing react.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
//
// Slice 2e / commit 2. Coverage:
//   - mergeIncomingMessage: append-new-row + replace-existing-by-id dedup.
//   - mergeIncomingMessage: optimistic-render path (tmp-id stays untouched
//     until the real persisted row arrives).
//   - ChatRail: renders seeded messages with role-specific bubbles.
//   - ChatRail: renders empty state when initialMessages is empty.
//   - ChatRail: optimistic append on Send, then dedup against realtime echo.
//
// The supabase realtime client is mocked at module-load so
// `useChatRealtime` doesn't try to open a real channel. We capture
// the on-message callback so tests can simulate broadcast events.
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// ── Mock the supabase browser client BEFORE importing the rail ──────────
type RealtimeHandler = (payload: { new: Record<string, unknown> }) => void;

let lastChannel: {
  name: string;
  handler: RealtimeHandler | null;
  removed: boolean;
} | null = null;

vi.mock("@/utils/supabase/client", () => {
  return {
    createClient: () => ({
      channel: (name: string) => {
        const ch = {
          name,
          handler: null as RealtimeHandler | null,
          removed: false,
          on: (
            _event: string,
            _filter: unknown,
            handler: RealtimeHandler,
          ) => {
            ch.handler = handler;
            return ch;
          },
          subscribe: () => ch,
        };
        lastChannel = ch;
        return ch;
      },
      removeChannel: (ch: { removed: boolean }) => {
        ch.removed = true;
      },
    }),
  };
});

import {
  ChatRail,
  mergeIncomingMessage,
  type DisplayMessage,
} from "../chat-rail";
import type { ChatMessageRow } from "../useChatRealtime";

const THREAD_ID = "11111111-1111-1111-1111-111111111111";

function makeRow(
  partial: Partial<ChatMessageRow> & { id: string; role: ChatMessageRow["role"] },
): ChatMessageRow {
  return {
    thread_id: THREAD_ID,
    content: "hi",
    tool_call: null,
    surface_event_id: null,
    run_id: null,
    created_at: "2026-05-02T00:00:00Z",
    ...partial,
  };
}

// ── Pure-function tests: mergeIncomingMessage ──────────────────────────

describe("mergeIncomingMessage", () => {
  it("appends a brand-new row at the end", () => {
    const prev: DisplayMessage[] = [
      makeRow({ id: "a", role: "user", content: "hello" }),
    ];
    const next = mergeIncomingMessage(
      prev,
      makeRow({ id: "b", role: "agent", content: "hi back" }),
    );
    expect(next).toHaveLength(2);
    expect(next[1].id).toBe("b");
    expect(next[1].role).toBe("agent");
    expect(prev).toHaveLength(1); // immutable
  });

  it("replaces an existing row in place when ids match (echo dedup)", () => {
    const prev: DisplayMessage[] = [
      { ...makeRow({ id: "a", role: "user", content: "draft" }), pending: true },
      makeRow({ id: "b", role: "agent", content: "ack" }),
    ];
    const next = mergeIncomingMessage(
      prev,
      makeRow({ id: "a", role: "user", content: "draft" }),
    );
    expect(next).toHaveLength(2);
    // Position preserved.
    expect(next[0].id).toBe("a");
    expect(next[1].id).toBe("b");
    // Pending flag dropped (replaced with persisted row).
    expect(next[0].pending).toBeUndefined();
  });

  it("leaves optimistic tmp-id rows alone (different id from persisted)", () => {
    const prev: DisplayMessage[] = [
      { ...makeRow({ id: "tmp-1", role: "user", content: "draft" }), pending: true },
    ];
    const next = mergeIncomingMessage(
      prev,
      makeRow({ id: "real-1", role: "user", content: "draft" }),
    );
    // Both rows present — caller (rail submit handler) is responsible
    // for swapping tmp-* on POST response, not the realtime hook.
    expect(next).toHaveLength(2);
    expect(next[0].id).toBe("tmp-1");
    expect(next[1].id).toBe("real-1");
  });
});

// ── Component tests: ChatRail (jsdom + react-dom) ──────────────────────

describe("ChatRail (component)", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    lastChannel = null;
    // Mock fetch for the Send path. Each test that needs it overrides.
    globalThis.fetch = vi.fn() as unknown as typeof fetch;
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  it("renders seeded messages with role-specific bubbles", () => {
    const seed: ChatMessageRow[] = [
      makeRow({ id: "u-1", role: "user", content: "hello" }),
      makeRow({ id: "a-1", role: "agent", content: "ack" }),
    ];
    act(() => {
      root.render(
        <ChatRail threadId={THREAD_ID} initialMessages={seed} />,
      );
    });
    const userBubbles = container.querySelectorAll(
      '[data-testid="chat-bubble-user"]',
    );
    const agentBubbles = container.querySelectorAll(
      '[data-testid="chat-bubble-agent"]',
    );
    expect(userBubbles.length).toBe(1);
    expect(agentBubbles.length).toBe(1);
    expect(container.textContent).toContain("hello");
    expect(container.textContent).toContain("ack");
  });

  it("renders the empty placeholder when initialMessages is empty", () => {
    act(() => {
      root.render(
        <ChatRail threadId={THREAD_ID} initialMessages={[]} />,
      );
    });
    expect(container.textContent).toContain("Type below to talk to the agent.");
    expect(
      container.querySelectorAll('[data-testid^="chat-bubble-"]').length,
    ).toBe(0);
  });

  it("appends a new bubble when the realtime hook fires", () => {
    act(() => {
      root.render(
        <ChatRail threadId={THREAD_ID} initialMessages={[]} />,
      );
    });
    expect(lastChannel).not.toBeNull();
    expect(lastChannel!.handler).not.toBeNull();
    expect(lastChannel!.name).toBe(`chat:${THREAD_ID}`);

    // Simulate a Postgres-Changes INSERT broadcast.
    act(() => {
      lastChannel!.handler!({
        new: {
          id: "agent-9",
          thread_id: THREAD_ID,
          role: "agent",
          content: "live ack",
          tool_call: null,
          surface_event_id: null,
          run_id: null,
          created_at: "2026-05-02T00:00:01Z",
        },
      });
    });
    const bubbles = container.querySelectorAll(
      '[data-testid="chat-bubble-agent"]',
    );
    expect(bubbles.length).toBe(1);
    expect(container.textContent).toContain("live ack");
  });

  it("posts user message to /api/chat/<thread>/message and replaces optimistic row on success", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        user_message: makeRow({
          id: "u-real",
          role: "user",
          content: "first nudge",
        }),
        agent_message: makeRow({
          id: "a-stub",
          role: "agent",
          content: "Got it — running...",
        }),
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    act(() => {
      root.render(
        <ChatRail threadId={THREAD_ID} initialMessages={[]} />,
      );
    });
    const textarea = container.querySelector(
      '[data-testid="chat-rail-textarea"]',
    ) as HTMLTextAreaElement;
    expect(textarea).not.toBeNull();

    // Set value via the React change pipeline: native input events.
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!;
      setter.call(textarea, "first nudge");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    // Click Send.
    const sendBtn = container.querySelector(
      '[data-testid="chat-rail-send"]',
    ) as HTMLButtonElement;
    expect(sendBtn).not.toBeNull();
    expect(sendBtn.disabled).toBe(false);
    await act(async () => {
      sendBtn.click();
      // Allow the awaited fetch + setState chain to settle.
      await Promise.resolve();
      await Promise.resolve();
    });

    // Fetch URL + body.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`/api/chat/${THREAD_ID}/message`);
    expect((init as RequestInit).method).toBe("POST");
    const body = JSON.parse((init as RequestInit).body as string);
    expect(body).toEqual({ content: "first nudge" });

    // The persisted user_message + the agent stub ack are rendered;
    // the optimistic tmp-* row is gone (filtered by id mismatch on response).
    const allBubbles = container.querySelectorAll(
      '[data-testid^="chat-bubble-"]',
    );
    expect(allBubbles.length).toBe(2);
    expect(container.textContent).toContain("first nudge");
    expect(container.textContent).toContain("Got it — running...");
  });

  it("does not double-render when realtime echo arrives before POST resolves (race)", async () => {
    // Hand-rolled deferred fetch so we can flush a realtime broadcast
    // BETWEEN the click and the POST resolution — the exact race the
    // mergeIncomingMessage swap on the success path defends against.
    let resolveFetch: ((value: Response) => void) | null = null;
    const fetchPromise = new Promise<Response>((res) => {
      resolveFetch = res;
    });
    const fetchMock = vi.fn().mockReturnValue(fetchPromise);
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    act(() => {
      root.render(
        <ChatRail threadId={THREAD_ID} initialMessages={[]} />,
      );
    });
    const textarea = container.querySelector(
      '[data-testid="chat-rail-textarea"]',
    ) as HTMLTextAreaElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )!.set!;
      setter.call(textarea, "race nudge");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const sendBtn = container.querySelector(
      '[data-testid="chat-rail-send"]',
    ) as HTMLButtonElement;
    act(() => {
      sendBtn.click();
    });

    // The realtime broadcast races ahead of the POST resolution and
    // delivers the persisted rows first.
    act(() => {
      lastChannel!.handler!({
        new: {
          id: "u-real",
          thread_id: THREAD_ID,
          role: "user",
          content: "race nudge",
          tool_call: null,
          surface_event_id: null,
          run_id: null,
          created_at: "2026-05-02T00:00:01Z",
        },
      });
      lastChannel!.handler!({
        new: {
          id: "a-stub",
          thread_id: THREAD_ID,
          role: "agent",
          content: "Got it — running...",
          tool_call: null,
          surface_event_id: null,
          run_id: null,
          created_at: "2026-05-02T00:00:02Z",
        },
      });
    });

    // Now resolve the POST with the SAME ids the realtime delivered.
    await act(async () => {
      resolveFetch!({
        ok: true,
        status: 200,
        json: async () => ({
          user_message: makeRow({
            id: "u-real",
            role: "user",
            content: "race nudge",
          }),
          agent_message: makeRow({
            id: "a-stub",
            role: "agent",
            content: "Got it — running...",
          }),
        }),
      } as Response);
      await Promise.resolve();
      await Promise.resolve();
    });

    // Expect exactly TWO bubbles in the DOM, not four. The success
    // path used mergeIncomingMessage to dedup against the rows the
    // realtime sub already added.
    const allBubbles = container.querySelectorAll(
      '[data-testid^="chat-bubble-"]',
    );
    expect(allBubbles.length).toBe(2);
    expect(
      container.querySelectorAll('[data-testid="chat-bubble-user"]').length,
    ).toBe(1);
    expect(
      container.querySelectorAll('[data-testid="chat-bubble-agent"]').length,
    ).toBe(1);
  });

  it("scrolls to the bottom when a new message lands", () => {
    const seed: ChatMessageRow[] = [
      makeRow({ id: "u-1", role: "user", content: "hello" }),
    ];
    // Stub scroll geometry — jsdom returns 0/0 by default. We assert
    // the rail attempted to set scrollTop = scrollHeight on the
    // messages container.
    let observedScrollTop: number | null = null;
    let scrollHeightStub = 999;
    Object.defineProperty(HTMLDivElement.prototype, "scrollHeight", {
      configurable: true,
      get() {
        return scrollHeightStub;
      },
    });
    Object.defineProperty(HTMLDivElement.prototype, "scrollTop", {
      configurable: true,
      get() {
        return observedScrollTop ?? 0;
      },
      set(v: number) {
        observedScrollTop = v;
      },
    });
    // Polyfill rAF for jsdom. The rail uses requestAnimationFrame to
    // defer scrollTop assignment.
    const rafSpy = vi
      .spyOn(globalThis, "requestAnimationFrame")
      .mockImplementation((cb) => {
        cb(0);
        return 1 as unknown as number;
      });

    act(() => {
      root.render(
        <ChatRail threadId={THREAD_ID} initialMessages={seed} />,
      );
    });
    // After render, the effect should have run and scrolled to bottom.
    expect(observedScrollTop).toBe(scrollHeightStub);

    // Simulate a realtime row landing. scrollHeight grows.
    scrollHeightStub = 2000;
    act(() => {
      lastChannel!.handler!({
        new: {
          id: "a-1",
          thread_id: THREAD_ID,
          role: "agent",
          content: "another",
          tool_call: null,
          surface_event_id: null,
          run_id: null,
          created_at: "2026-05-02T00:00:01Z",
        },
      });
    });
    expect(observedScrollTop).toBe(2000);
    rafSpy.mockRestore();
  });
});
