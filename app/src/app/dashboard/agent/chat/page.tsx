/* eslint-disable */
// @ts-nocheck
"use client";

import React, { useState, useRef, useEffect, useCallback } from "react";
import { Target, Sparkles, FileText, Users, ListChecks, Copy, Check, ChevronDown, ChevronRight } from "lucide-react";

interface ToolCall {
  tool: string;
  params: Record<string, unknown>;
}
interface ToolResult {
  tool: string;
  result: unknown;
  error?: string;
}
interface Message {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCall?: ToolCall;
  toolResult?: ToolResult;
}

const QUICK_ACTIONS = [
  { label: "Create a goal", prompt: "Create a goal to ", icon: Target },
  { label: "Draft a post", prompt: "Write a LinkedIn post about ", icon: FileText },
  { label: "Improve my draft", prompt: "Improve this draft:\n\n", icon: Sparkles },
  { label: "Show my goals", prompt: "What are my current active goals?", icon: ListChecks },
  { label: "My accounts", prompt: "Show me my connected social accounts", icon: Users },
];

const TOOL_LABELS = {
  create_goal: "Creating goal",
  list_goals: "Fetching goals",
  generate_post: "Generating post",
  improve_post: "Improving draft",
  list_accounts: "Checking accounts",
  list_posts: "Fetching posts",
};

function ToolCallCard({ toolCall, toolResult }: { toolCall?: ToolCall; toolResult?: ToolResult }) {
  const [expanded, setExpanded] = useState(false);
  if (!toolCall && !toolResult) return null;

  const tool = toolCall?.tool || toolResult?.tool || "";
  const label = TOOL_LABELS[tool] || tool;

  return (
    <div style={{
      margin: "8px 0", padding: "10px 14px", borderRadius: 10,
      border: "1px solid rgba(52,224,187,0.2)", background: "rgba(52,224,187,0.04)",
    }}>
      <div onClick={() => setExpanded(e => !e)} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
        {expanded ? <ChevronDown size={12} style={{ color: "var(--teal)" }} /> : <ChevronRight size={12} style={{ color: "var(--teal)" }} />}
        <span style={{ fontSize: 12, color: "var(--teal)", fontWeight: 500 }}>{label}</span>
        {toolResult?.error && <span style={{ fontSize: 11, color: "var(--red)", marginLeft: "auto" }}>failed</span>}
        {toolResult && !toolResult.error && <Check size={12} style={{ color: "var(--teal)", marginLeft: "auto" }} />}
      </div>
      {expanded && toolResult && (
        <pre style={{ marginTop: 8, fontSize: 11, color: "var(--text-2)", whiteSpace: "pre-wrap", wordBreak: "break-word", maxHeight: 200, overflowY: "auto" }}>
          {typeof toolResult.result === "string" ? toolResult.result : JSON.stringify(toolResult.result, null, 2)}
        </pre>
      )}
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 2000); }}
      style={{ display: "inline-flex", alignItems: "center", gap: 4, padding: "3px 8px", borderRadius: 6, fontSize: 10, color: copied ? "var(--teal)" : "var(--text-3)", background: "var(--bg-3)", border: "1px solid var(--border-1)", cursor: "pointer" }}>
      {copied ? <Check size={10} /> : <Copy size={10} />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}

export default function AgentChatPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [platform, setPlatform] = useState("linkedin");
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const scrollToBottom = useCallback(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth" }); }, []);
  useEffect(() => { scrollToBottom(); }, [messages, scrollToBottom]);

  const send = async (text?: string) => {
    const msg = (text ?? input).trim();
    if (!msg || loading) return;

    const userMsg: Message = { role: "user", content: msg };
    const newMessages = [...messages, userMsg];
    setMessages(newMessages);
    setInput("");
    setLoading(true);

    try {
      const res = await fetch("/api/agent/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: newMessages.filter(m => m.role !== "tool"), platform }),
      });

      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setMessages([...newMessages, { role: "assistant", content: `Error: ${body.error ?? res.statusText}` }]);
        return;
      }

      const data = await res.json();
      const updatedMessages = [...newMessages];

      // Add tool call/result messages if present
      if (data.toolResults?.length) {
        for (const tr of data.toolResults) {
          updatedMessages.push(tr);
        }
      }

      // Add the final reply
      updatedMessages.push({ role: "assistant", content: data.reply });
      setMessages(updatedMessages);
    } catch (err) {
      setMessages([...newMessages, { role: "assistant", content: `Network error: ${err instanceof Error ? err.message : "unknown"}` }]);
    } finally {
      setLoading(false);
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); }
  };

  return (
    <div className="page" style={{ display: "flex", flexDirection: "column", height: "calc(100vh - 56px)", padding: 0 }}>
      {/* Header */}
      <div style={{ padding: "16px 24px", borderBottom: "1px solid var(--border-1)", display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 18, fontWeight: 600, color: "var(--text-0)" }}>Chat with Rova</div>
          <div style={{ fontSize: 12, color: "var(--text-3)" }}>
            Create goals, draft posts, manage accounts, plan strategy
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="mono" style={{ fontSize: 10, color: "var(--text-3)", textTransform: "uppercase" }}>Platform</span>
          <select value={platform} onChange={e => setPlatform(e.target.value)}
            style={{ background: "var(--bg-2)", border: "1px solid var(--border-1)", borderRadius: 8, padding: "4px 10px", fontSize: 12, color: "var(--text-1)", cursor: "pointer" }}>
            {["linkedin", "instagram", "twitter", "tiktok", "facebook"].map(p => (
              <option key={p} value={p}>{p.charAt(0).toUpperCase() + p.slice(1)}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Messages */}
      <div style={{ flex: 1, overflowY: "auto", padding: "20px 24px" }}>
        {messages.length === 0 && (
          <div style={{ textAlign: "center", padding: "60px 20px" }}>
            <div style={{ fontFamily: "var(--display)", fontSize: 32, color: "var(--text-0)", marginBottom: 12 }}>What can I help with?</div>
            <div style={{ fontSize: 13, color: "var(--text-3)", marginBottom: 28, maxWidth: 420, margin: "0 auto 28px" }}>
              I can create goals, draft and improve posts, check your accounts, and plan your content strategy. Try one of these:
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
              {QUICK_ACTIONS.map(action => {
                const Ic = action.icon;
                return (
                  <button key={action.label} onClick={() => { if (action.prompt.endsWith("?")) { send(action.prompt); } else { setInput(action.prompt); inputRef.current?.focus(); } }}
                    style={{ padding: "8px 14px", background: "var(--bg-2)", border: "1px solid var(--border-1)", borderRadius: 10, fontSize: 12.5, color: "var(--text-1)", cursor: "pointer", transition: "all 150ms ease", display: "flex", alignItems: "center", gap: 6 }}
                    onMouseEnter={e => { e.currentTarget.style.borderColor = "rgba(52,224,187,0.4)"; e.currentTarget.style.color = "var(--teal)"; }}
                    onMouseLeave={e => { e.currentTarget.style.borderColor = "var(--border-1)"; e.currentTarget.style.color = "var(--text-1)"; }}>
                    <Ic size={13} /> {action.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {messages.map((msg, i) => {
          // Tool call cards
          if (msg.toolCall) return <ToolCallCard key={i} toolCall={msg.toolCall} />;
          if (msg.toolResult) return <ToolCallCard key={i} toolResult={msg.toolResult} />;
          if (msg.role === "tool") return null;

          return (
            <div key={i} style={{ marginBottom: 20, display: "flex", gap: 12, alignItems: "flex-start" }}>
              <div style={{
                width: 28, height: 28, borderRadius: "50%", flexShrink: 0, marginTop: 2,
                display: "grid", placeItems: "center", fontSize: 11, fontWeight: 600,
                background: msg.role === "user" ? "var(--bg-4)" : "rgba(52,224,187,0.15)",
                color: msg.role === "user" ? "var(--text-2)" : "var(--teal)",
              }}>
                {msg.role === "user" ? "U" : "R"}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="mono" style={{ fontSize: 10, color: "var(--text-4)", marginBottom: 4, textTransform: "uppercase" }}>
                  {msg.role === "user" ? "You" : "Rova"}
                </div>
                <div style={{ fontSize: 13.5, lineHeight: 1.65, color: "var(--text-1)", whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
                  {msg.content}
                </div>
                {msg.role === "assistant" && msg.content.length > 50 && (
                  <div style={{ marginTop: 6 }}><CopyButton text={msg.content} /></div>
                )}
              </div>
            </div>
          );
        })}

        {loading && (
          <div style={{ marginBottom: 20, display: "flex", gap: 12, alignItems: "flex-start" }}>
            <div style={{ width: 28, height: 28, borderRadius: "50%", flexShrink: 0, marginTop: 2, display: "grid", placeItems: "center", fontSize: 11, fontWeight: 600, background: "rgba(52,224,187,0.15)", color: "var(--teal)" }}>R</div>
            <div style={{ flex: 1 }}>
              <div className="mono" style={{ fontSize: 10, color: "var(--text-4)", marginBottom: 4, textTransform: "uppercase" }}>Rova</div>
              <div style={{ display: "flex", gap: 4, alignItems: "center" }}>
                <span className="pulse-dot" />
                <span style={{ fontSize: 12, color: "var(--text-3)" }}>Working on it...</span>
              </div>
            </div>
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Input */}
      <div style={{ padding: "12px 24px 16px", borderTop: "1px solid var(--border-1)", background: "var(--bg-1)", flexShrink: 0 }}>
        <div style={{ display: "flex", gap: 10, alignItems: "flex-end", background: "var(--bg-2)", border: "1px solid var(--border-1)", borderRadius: 14, padding: "10px 14px" }}>
          <textarea ref={inputRef} value={input} onChange={e => setInput(e.target.value)} onKeyDown={handleKeyDown}
            placeholder="Ask Rova to create a goal, draft a post, or anything else..."
            rows={1} style={{ flex: 1, background: "transparent", border: "none", outline: "none", fontSize: 13.5, color: "var(--text-0)", resize: "none", lineHeight: 1.5, maxHeight: 120, fontFamily: "inherit" }}
            onInput={e => { const el = e.currentTarget; el.style.height = "auto"; el.style.height = Math.min(el.scrollHeight, 120) + "px"; }} />
          <button onClick={() => send()} disabled={!input.trim() || loading}
            style={{ padding: "6px 16px", borderRadius: 10, border: "none", background: input.trim() && !loading ? "var(--teal)" : "var(--bg-4)", color: input.trim() && !loading ? "#000" : "var(--text-4)", fontSize: 12, fontWeight: 600, cursor: input.trim() && !loading ? "pointer" : "not-allowed", transition: "all 150ms ease", flexShrink: 0 }}>
            Send
          </button>
        </div>
        <div className="mono" style={{ fontSize: 10, color: "var(--text-4)", marginTop: 6, textAlign: "center" }}>
          Enter to send · Shift+Enter for new line
        </div>
      </div>
    </div>
  );
}
