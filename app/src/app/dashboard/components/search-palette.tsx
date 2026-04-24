/* eslint-disable */
// @ts-nocheck
"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { Icon } from "@/components/handoff/Icons";

// ─── types ──────────────────────────────────────────────────────────────────

type ResultKind = "page" | "goal" | "post" | "action";

interface SearchResult {
  id: string;
  kind: ResultKind;
  label: string;
  sub?: string;
  href?: string;
  onSelect?: () => void;
}

// ─── static data ────────────────────────────────────────────────────────────

const PAGES: SearchResult[] = [
  { id: "p-dashboard",  kind: "page", label: "Dashboard",       sub: "Overview & metrics",           href: "/dashboard" },
  { id: "p-queue",      kind: "page", label: "Approval Queue",  sub: "Review pending actions",        href: "/dashboard/approvals" },
  { id: "p-chat",       kind: "page", label: "Chat with Agent", sub: "Ask the agent anything",        href: "/dashboard/agent/chat" },
  { id: "p-outreach",   kind: "page", label: "Outreach",        sub: "LinkedIn & Instagram campaigns",href: "/dashboard/outreach" },
  { id: "p-analytics",  kind: "page", label: "Analytics",       sub: "Follower & engagement stats",   href: "/dashboard/analytics" },
  { id: "p-runs",       kind: "page", label: "Agent Runs",      sub: "Execution history",             href: "/dashboard/agent/runs" },
  { id: "p-memory",     kind: "page", label: "Agent Memory",    sub: "Long-term learned facts",       href: "/dashboard/agent/memory" },
  { id: "p-settings",   kind: "page", label: "Settings",        sub: "API keys & preferences",        href: "/dashboard/settings" },
];

const KIND_LABEL: Record<ResultKind, string> = {
  page:   "Page",
  goal:   "Goal",
  post:   "Post",
  action: "Action",
};

const KIND_COLOR: Record<ResultKind, string> = {
  page:   "var(--teal)",
  goal:   "var(--violet)",
  post:   "var(--amber)",
  action: "var(--blue)",
};

// ─── helpers ────────────────────────────────────────────────────────────────

function kindTag(kind: ResultKind) {
  return (
    <span
      style={{
        fontSize: 9,
        letterSpacing: "0.14em",
        textTransform: "uppercase",
        fontWeight: 600,
        color: KIND_COLOR[kind],
        background: `color-mix(in srgb, ${KIND_COLOR[kind]} 14%, transparent)`,
        border: `1px solid color-mix(in srgb, ${KIND_COLOR[kind]} 30%, transparent)`,
        borderRadius: 999,
        padding: "2px 7px",
        flexShrink: 0,
      }}
    >
      {KIND_LABEL[kind]}
    </span>
  );
}

function highlight(text: string, query: string) {
  if (!query.trim()) return <>{text}</>;
  const idx = text.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return <>{text}</>;
  return (
    <>
      {text.slice(0, idx)}
      <mark style={{ background: "rgba(52,224,187,0.25)", color: "var(--teal)", borderRadius: 2 }}>
        {text.slice(idx, idx + query.length)}
      </mark>
      {text.slice(idx + query.length)}
    </>
  );
}

// ─── component ──────────────────────────────────────────────────────────────

interface SearchPaletteProps {
  open: boolean;
  onClose: () => void;
}

export function SearchPalette({ open, onClose }: SearchPaletteProps) {
  const [query, setQuery] = useState("");
  const [goals, setGoals] = useState<SearchResult[]>([]);
  const [posts, setPosts] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // fetch dynamic data once palette opens
  useEffect(() => {
    if (!open) return;
    setQuery("");
    setCursor(0);
    setTimeout(() => inputRef.current?.focus(), 60);

    setLoading(true);
    Promise.all([
      fetch("/api/goals").then(r => r.ok ? r.json() : { goals: [] }).catch(() => ({ goals: [] })),
      fetch("/api/posts").then(r => r.ok ? r.json() : { posts: [] }).catch(() => ({ posts: [] })),
    ]).then(([gData, pData]) => {
      const goalResults: SearchResult[] = (gData.goals ?? []).slice(0, 20).map((g: any) => ({
        id: `goal-${g.id}`,
        kind: "goal" as ResultKind,
        label: g.target_description ?? g.goal_type,
        sub: `${g.goal_type} · ${g.platform ?? "all platforms"}`,
        href: "/dashboard",
      }));
      const postResults: SearchResult[] = (pData.posts ?? []).slice(0, 30).map((p: any) => ({
        id: `post-${p.id}`,
        kind: "post" as ResultKind,
        label: (p.content ?? "").slice(0, 80) + ((p.content ?? "").length > 80 ? "…" : ""),
        sub: `${p.platform} · ${p.status}`,
        href: `/dashboard/approvals`,
      }));
      setGoals(goalResults);
      setPosts(postResults);
      setLoading(false);
    });
  }, [open]);

  // compute filtered results
  const results: SearchResult[] = React.useMemo(() => {
    const q = query.toLowerCase().trim();
    const filter = (items: SearchResult[]) =>
      items.filter(
        r =>
          r.label.toLowerCase().includes(q) ||
          (r.sub ?? "").toLowerCase().includes(q)
      );

    if (!q) {
      // default view: pages + first 4 goals
      return [...PAGES, ...goals.slice(0, 4)];
    }
    return [...filter(PAGES), ...filter(goals), ...filter(posts)];
  }, [query, goals, posts]);

  // keyboard navigation
  const handleKey = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setCursor(c => Math.min(c + 1, results.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setCursor(c => Math.max(c - 1, 0));
      } else if (e.key === "Escape") {
        onClose();
      } else if (e.key === "Enter") {
        const r = results[cursor];
        if (!r) return;
        if (r.onSelect) { r.onSelect(); onClose(); }
        else if (r.href) {
          // navigate programmatically
          window.location.href = r.href;
          onClose();
        }
      }
    },
    [results, cursor, onClose]
  );

  // keep cursor item visible
  useEffect(() => {
    const el = listRef.current?.querySelector(`[data-idx="${cursor}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  // reset cursor when results change
  useEffect(() => { setCursor(0); }, [results.length]);

  return (
    <AnimatePresence>
      {open && (
        <>
          {/* backdrop */}
          <motion.div
            key="palette-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            onClick={onClose}
            style={{
              position: "fixed", inset: 0, zIndex: 200,
              background: "rgba(5,6,8,0.72)",
              backdropFilter: "blur(6px)",
            }}
          />

          {/* panel */}
          <motion.div
            key="palette-panel"
            initial={{ opacity: 0, y: -16, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.97 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            style={{
              position: "fixed",
              top: "12%",
              left: "50%",
              transform: "translateX(-50%)",
              zIndex: 201,
              width: "min(640px, 92vw)",
              background: "var(--bg-1)",
              border: "1px solid var(--border-2)",
              borderRadius: "var(--radius-xl)",
              boxShadow: "0 40px 80px -20px rgba(0,0,0,0.8), 0 1px 0 rgba(255,255,255,0.05) inset",
              overflow: "hidden",
            }}
          >
            {/* input row */}
            <div
              style={{
                display: "flex", alignItems: "center", gap: 10,
                padding: "14px 16px",
                borderBottom: "1px solid var(--border-1)",
              }}
            >
              <Icon.Search style={{ color: "var(--text-3)", flexShrink: 0 }} />
              <input
                ref={inputRef}
                value={query}
                onChange={e => setQuery(e.target.value)}
                onKeyDown={handleKey}
                placeholder="Search pages, goals, posts…"
                style={{
                  flex: 1, background: "none", border: "none", outline: "none",
                  fontSize: 15, color: "var(--text-0)",
                  caretColor: "var(--teal)",
                }}
              />
              {loading && (
                <div
                  style={{
                    width: 14, height: 14, border: "2px solid var(--border-2)",
                    borderTopColor: "var(--teal)", borderRadius: "50%",
                    animation: "spin 0.7s linear infinite",
                    flexShrink: 0,
                  }}
                />
              )}
              <kbd
                style={{
                  fontSize: 10, color: "var(--text-3)",
                  background: "var(--bg-3)", border: "1px solid var(--border-1)",
                  borderRadius: 5, padding: "2px 6px", flexShrink: 0,
                }}
              >
                ESC
              </kbd>
            </div>

            {/* results */}
            <div
              ref={listRef}
              style={{ maxHeight: 380, overflowY: "auto", padding: "8px 0" }}
            >
              {results.length === 0 && !loading && (
                <div
                  style={{
                    textAlign: "center", padding: "32px 0",
                    color: "var(--text-3)", fontSize: 13,
                  }}
                >
                  No results for &ldquo;{query}&rdquo;
                </div>
              )}

              {results.map((r, i) => (
                <ResultRow
                  key={r.id}
                  result={r}
                  query={query}
                  active={cursor === i}
                  dataIdx={i}
                  onClick={() => {
                    if (r.onSelect) { r.onSelect(); onClose(); }
                    else if (r.href) { window.location.href = r.href; onClose(); }
                  }}
                  onMouseEnter={() => setCursor(i)}
                />
              ))}
            </div>

            {/* footer */}
            <div
              style={{
                display: "flex", alignItems: "center", gap: 16,
                padding: "10px 16px",
                borderTop: "1px solid var(--border-1)",
                fontSize: 11, color: "var(--text-3)",
                fontFamily: "var(--mono)",
              }}
            >
              <span><kbd style={kbdStyle}>↑↓</kbd> navigate</span>
              <span><kbd style={kbdStyle}>↵</kbd> open</span>
              <span style={{ marginLeft: "auto" }}>{results.length} result{results.length !== 1 ? "s" : ""}</span>
            </div>
          </motion.div>

          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </>
      )}
    </AnimatePresence>
  );
}

const kbdStyle: React.CSSProperties = {
  background: "var(--bg-3)", border: "1px solid var(--border-1)",
  borderRadius: 4, padding: "1px 5px", fontSize: 10,
};

function ResultRow({
  result, query, active, dataIdx, onClick, onMouseEnter,
}: {
  result: SearchResult;
  query: string;
  active: boolean;
  dataIdx: number;
  onClick: () => void;
  onMouseEnter: () => void;
}) {
  return (
    <div
      data-idx={dataIdx}
      onClick={onClick}
      onMouseEnter={onMouseEnter}
      style={{
        display: "flex", alignItems: "center", gap: 12,
        padding: "9px 16px",
        cursor: "pointer",
        background: active ? "var(--bg-3)" : "transparent",
        borderRadius: active ? "var(--radius-s)" : undefined,
        margin: active ? "0 8px" : "0 8px",
        transition: "background 100ms ease",
      }}
    >
      {/* icon */}
      <div
        style={{
          width: 30, height: 30, borderRadius: "var(--radius-s)",
          background: `color-mix(in srgb, ${KIND_COLOR[result.kind]} 10%, var(--bg-3))`,
          border: `1px solid color-mix(in srgb, ${KIND_COLOR[result.kind]} 20%, var(--border-1))`,
          display: "grid", placeItems: "center",
          color: KIND_COLOR[result.kind],
          flexShrink: 0,
        }}
      >
        {result.kind === "page"   && <Icon.Dashboard style={{ width: 14, height: 14 }} />}
        {result.kind === "goal"   && <Icon.Bolt      style={{ width: 14, height: 14 }} />}
        {result.kind === "post"   && <Icon.Edit      style={{ width: 14, height: 14 }} />}
        {result.kind === "action" && <Icon.Arrow     style={{ width: 14, height: 14 }} />}
      </div>

      {/* text */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, color: "var(--text-0)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {highlight(result.label, query)}
        </div>
        {result.sub && (
          <div style={{ fontSize: 11, color: "var(--text-3)", fontFamily: "var(--mono)", marginTop: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {result.sub}
          </div>
        )}
      </div>

      {kindTag(result.kind)}

      {active && (
        <Icon.Arrow style={{ width: 12, height: 12, color: "var(--text-3)", flexShrink: 0 }} />
      )}
    </div>
  );
}
