// chat-rail.tsx — Per-goal chat rail (right pane on /g/[goal_id]).
//
// Phase 2 Slice 2e / commit 2. The chat rail is the user's intake +
// nudge surface. One thread per (user_id, goal_id) (migration 008);
// messages append in `chat_message` and stream live via Postgres
// Changes (Realtime publication seeded in 008).
//
// UX:
//   * Newest-at-bottom column. Scroll to bottom on each new message.
//   * Simple <textarea> + Send button. Enter submits; Shift+Enter
//     inserts a newline.
//   * Optimistic render: user's outgoing message appears immediately
//     with a `pending` flag; the realtime echo (or POST response)
//     replaces it in place by id.
//
// The actual run-dispatch wiring (POST inserts both the user message
// AND a stubbed agent ack) lands in commit 3 — this commit just builds
// the UI; the POST endpoint is a fetch to /api/chat/<thread_id>/message
// which 404s today.
"use client";
import * as React from "react";
import {
  useChatRealtime,
  type ChatMessageRow,
} from "./useChatRealtime";

type Props = {
  threadId: string;
  initialMessages: ChatMessageRow[];
};

export type DisplayMessage = ChatMessageRow & {
  // Locally-minted negative ids for optimistic renders so they sort
  // ahead of any persisted row but get reconciled on echo.
  pending?: boolean;
};

export const MAX_LEN = 8000;

/**
 * Merge an incoming chat row into a list, replacing any existing row
 * with the same id (de-dup against optimistic echo). Pure — exported
 * so tests don't need a React render.
 */
export function mergeIncomingMessage(
  prev: DisplayMessage[],
  row: ChatMessageRow,
): DisplayMessage[] {
  const idx = prev.findIndex((m) => m.id === row.id);
  if (idx >= 0) {
    const next = [...prev];
    next[idx] = row;
    return next;
  }
  return [...prev, row];
}

export function ChatRail({ threadId, initialMessages }: Props) {
  const [messages, setMessages] = React.useState<DisplayMessage[]>(
    initialMessages,
  );
  const [draft, setDraft] = React.useState<string>("");
  const [posting, setPosting] = React.useState<boolean>(false);
  const [error, setError] = React.useState<string | null>(null);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);

  // Scroll to bottom whenever messages change. Defer to next frame so
  // the DOM has the new row laid out.
  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [messages.length]);

  const handleRealtime = React.useCallback((row: ChatMessageRow) => {
    setMessages((prev) => mergeIncomingMessage(prev, row));
  }, []);
  useChatRealtime(threadId, handleRealtime);

  const submit = React.useCallback(async () => {
    const trimmed = draft.trim();
    if (!trimmed || posting) return;
    if (trimmed.length > MAX_LEN) {
      setError(`Message too long (max ${MAX_LEN} chars).`);
      return;
    }
    setError(null);
    setPosting(true);

    // Optimistic render with a tmp id. We won't reconcile by id — the
    // realtime echo will arrive with a real uuid. Mark as pending so
    // the UI can render it greyed out, then we drop it from local
    // state once any non-pending message lands after it.
    const tmpId = `tmp-${Date.now()}`;
    const optimistic: DisplayMessage = {
      id: tmpId,
      thread_id: threadId,
      role: "user",
      content: trimmed,
      tool_call: null,
      surface_event_id: null,
      run_id: null,
      created_at: new Date().toISOString(),
      pending: true,
    };
    setMessages((prev) => [...prev, optimistic]);
    setDraft("");

    try {
      const resp = await fetch(`/api/chat/${threadId}/message`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: trimmed }),
      });
      if (!resp.ok) {
        const body = await resp.text();
        setError(`Send failed (${resp.status}): ${body.slice(0, 200)}`);
        // Roll back the optimistic row.
        setMessages((prev) => prev.filter((m) => m.id !== tmpId));
        return;
      }
      const data = (await resp.json()) as {
        user_message: ChatMessageRow;
        agent_message?: ChatMessageRow;
      };
      // Replace tmp with the real row; append the ack if provided.
      // The realtime sub may deliver the same rows (race: broadcast
      // arriving before POST resolves), so go through the same
      // mergeIncomingMessage helper used by the realtime handler —
      // appends a fresh row, replaces in place if the id is already
      // there. Without this, a fast broadcast yields duplicate
      // bubbles.
      setMessages((prev) => {
        let next = prev.filter((m) => m.id !== tmpId);
        next = mergeIncomingMessage(next, data.user_message);
        if (data.agent_message) {
          next = mergeIncomingMessage(next, data.agent_message);
        }
        return next;
      });
    } catch (exc) {
      setError(
        exc instanceof Error ? exc.message : "send failed (network)",
      );
      setMessages((prev) => prev.filter((m) => m.id !== tmpId));
    } finally {
      setPosting(false);
    }
  }, [draft, posting, threadId]);

  const onKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        void submit();
      }
    },
    [submit],
  );

  return (
    <aside
      className="flex h-full min-h-[600px] flex-col rounded-[2px] border border-border bg-card"
      aria-label="Chat with agent"
    >
      <header className="border-b border-border px-4 py-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        Chat
      </header>
      <div
        ref={scrollRef}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-3"
        role="log"
        aria-live="polite"
        data-testid="chat-rail-messages"
      >
        {messages.length === 0 ? (
          <div className="text-sm text-muted-foreground">
            Type below to talk to the agent.
          </div>
        ) : (
          messages.map((m) => <ChatBubble key={m.id} m={m} />)
        )}
      </div>
      <footer className="border-t border-border px-3 py-2">
        {error ? (
          <div
            role="alert"
            className="mb-2 rounded-[2px] border border-[var(--red)]/40 bg-[var(--bg-2)] px-2 py-1 text-xs text-[var(--red)]"
          >
            {error}
          </div>
        ) : null}
        <textarea
          className="w-full resize-none rounded-[2px] border border-border bg-[var(--bg-4)] px-2 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:border-[var(--border-3)] focus:outline-none"
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Send a message…"
          disabled={posting}
          data-testid="chat-rail-textarea"
        />
        <div className="mt-1 flex items-center justify-between">
          <span className="text-[10px] text-muted-foreground">
            Enter to send · Shift+Enter for newline
          </span>
          <button
            type="button"
            className="rounded-[2px] bg-[var(--bg-4)] border border-border px-3 py-1 text-xs font-medium text-foreground hover:bg-[var(--bg-3)] disabled:opacity-50"
            onClick={() => void submit()}
            disabled={posting || !draft.trim()}
            data-testid="chat-rail-send"
          >
            {posting ? "Sending…" : "Send"}
          </button>
        </div>
      </footer>
    </aside>
  );
}

function ChatBubble({ m }: { m: DisplayMessage }) {
  const isUser = m.role === "user";
  return (
    <div
      className={`flex ${isUser ? "justify-end" : "justify-start"}`}
      data-testid={`chat-bubble-${m.role}`}
    >
      <div
        className={[
          "max-w-[85%] rounded-[2px] px-3 py-2 text-sm whitespace-pre-wrap break-words",
          isUser
            ? "bg-[var(--bg-4)] text-foreground"
            : "bg-[var(--bg-3)] text-foreground border border-border",
          m.pending ? "opacity-60" : "",
        ].join(" ")}
      >
        {m.content ?? <em className="text-xs opacity-70">(no content)</em>}
      </div>
    </div>
  );
}
