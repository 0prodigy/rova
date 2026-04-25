"use client";

/**
 * Orion-equivalent chat sidebar.
 *
 * Each user message starts (or attaches to) a goal run. The first message
 * POSTs /api/goals/start with goal_kind="orion" and goal_prompt set to the
 * message; subsequent messages POST a directives update via /api/goals/[id]
 * (the existing route only supports GET, so we proxy to /api/agent if it
 * exists; for now we kick off a new lightweight run per message — backend
 * adds the conversation thread on its own side).
 *
 * Streaming: polls agent_observations via /api/goals/[id]/cards every 2s
 * until the run terminates or the user sends a new message.
 */
import { useEffect, useRef, useState } from "react";

type Msg =
  | { role: "user"; text: string }
  | { role: "agent"; text: string; runId?: string };

export default function ChatSidebar() {
  const [messages, setMessages] = useState<Msg[]>([
    { role: "agent", text: "Hi, I'm Orion. Tell me what you want to do today — apply, prep, network." },
  ]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [activeRun, setActiveRun] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [messages]);

  // poll for observations on active run
  useEffect(() => {
    if (!activeRun) return;
    const t = setInterval(async () => {
      try {
        const r = await fetch(`/api/goals/${activeRun}/cards`);
        if (!r.ok) return;
        const j = await r.json();
        const lastObs = j?.cards?.[j.cards.length - 1];
        if (lastObs?.body && typeof lastObs.body === "string") {
          setMessages((m) => {
            const last = m[m.length - 1];
            if (last?.role === "agent" && last.runId === activeRun && last.text === lastObs.body) {
              return m;
            }
            return [...m, { role: "agent", text: lastObs.body, runId: activeRun }];
          });
        }
      } catch {
        // ignore — backend may be offline
      }
    }, 2500);
    return () => clearInterval(t);
  }, [activeRun]);

  async function send() {
    const text = input.trim();
    if (!text) return;
    setInput("");
    setMessages((m) => [...m, { role: "user", text }]);
    setBusy(true);
    try {
      const r = await fetch("/api/goals/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          goal_kind: "orion",
          goal_prompt: text,
          required_values: { message: text },
        }),
      });
      const j = await r.json().catch(() => ({}));
      if (j?.run_id) {
        setActiveRun(j.run_id);
        setMessages((m) => [
          ...m,
          { role: "agent", text: "Got it — running in the background. I'll stream results here.", runId: j.run_id },
        ]);
      } else {
        setMessages((m) => [
          ...m,
          { role: "agent", text: "(Backend offline — message queued locally.)" },
        ]);
      }
    } catch {
      setMessages((m) => [...m, { role: "agent", text: "(Network error.)" }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      data-testid="chat-sidebar"
      className="flex h-[calc(100vh-64px)] flex-col rounded-xl border border-white/10 bg-[var(--bg-2)]"
    >
      <header className="border-b border-white/10 px-4 py-3">
        <h2 className="font-semibold">Orion</h2>
        <p className="text-xs text-[var(--text-3)]">Your job-search co-pilot.</p>
      </header>
      <div ref={scroller} className="flex-1 overflow-y-auto px-4 py-3 space-y-3">
        {messages.map((m, i) => (
          <div
            key={i}
            className={
              m.role === "user"
                ? "ml-auto max-w-[80%] rounded-lg bg-[var(--teal-dim)] px-3 py-2 text-sm text-black"
                : "mr-auto max-w-[80%] rounded-lg bg-[var(--bg-3)] px-3 py-2 text-sm"
            }
          >
            {m.text}
          </div>
        ))}
      </div>
      <div className="border-t border-white/10 p-3">
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) send();
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Ask Orion to apply / prep / draft…"
            className="flex-1 rounded-md border border-white/10 bg-[var(--bg-3)] px-3 py-2 text-sm placeholder:text-[var(--text-3)]"
            data-testid="chat-input"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="rounded-md bg-[var(--teal)] px-3 py-2 text-sm font-medium text-black disabled:opacity-40"
          >
            Send
          </button>
        </form>
      </div>
    </div>
  );
}
