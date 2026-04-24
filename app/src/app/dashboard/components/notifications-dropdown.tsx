/* eslint-disable */
// @ts-nocheck
"use client";

import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Icon } from "@/components/handoff/Icons";

// ─── types ──────────────────────────────────────────────────────────────────

type NotifKind = "agent" | "approval" | "post" | "system";

interface Notification {
  id: string;
  kind: NotifKind;
  title: string;
  body: string;
  ts: Date;
  read: boolean;
  href?: string;
}

const KIND_COLOR: Record<NotifKind, string> = {
  agent:    "var(--teal)",
  approval: "var(--amber)",
  post:     "var(--blue)",
  system:   "var(--text-3)",
};

const KIND_ICON: Record<NotifKind, React.FC<any>> = {
  agent:    Icon.Brain,
  approval: Icon.Queue,
  post:     Icon.Edit,
  system:   Icon.Settings,
};

function relativeTime(d: Date): string {
  const secs = Math.round((Date.now() - d.getTime()) / 1000);
  if (secs < 60) return "just now";
  const mins = Math.round(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

// ─── component ──────────────────────────────────────────────────────────────

interface NotificationsDropdownProps {
  open: boolean;
  onClose: () => void;
}

export function NotificationsDropdown({ open, onClose }: NotificationsDropdownProps) {
  const [notifs, setNotifs] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);

  // close on outside click
  useEffect(() => {
    if (!open) return;
    function handler(e: MouseEvent) {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        onClose();
      }
    }
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open, onClose]);

  // fetch agent observations as notifications
  useEffect(() => {
    if (!open) return;
    setLoading(true);

    Promise.all([
      fetch("/api/agent/observations?limit=6")
        .then(r => r.ok ? r.json() : { observations: [] })
        .catch(() => ({ observations: [] })),
      fetch("/api/agent/runs?limit=4")
        .then(r => r.ok ? r.json() : { runs: [] })
        .catch(() => ({ runs: [] })),
    ]).then(([obsData, runsData]) => {
      const from_obs: Notification[] = (obsData.observations ?? []).map((o: any, i: number) => ({
        id: `obs-${o.id ?? i}`,
        kind: "agent" as NotifKind,
        title: o.node_id ? `Agent · ${o.node_id}` : "Agent observation",
        body: (o.thought ?? o.action ?? "No detail").slice(0, 120),
        ts: new Date(o.created_at ?? Date.now()),
        read: false,
        href: "/dashboard/agent/runs",
      }));

      const from_runs: Notification[] = (runsData.runs ?? [])
        .filter((r: any) => r.status === "waiting_approval" || r.status === "error")
        .map((r: any) => ({
          id: `run-${r.id}`,
          kind: r.status === "waiting_approval" ? ("approval" as NotifKind) : ("system" as NotifKind),
          title: r.status === "waiting_approval" ? "Action needs approval" : "Agent run errored",
          body: `Goal: ${r.goal_type?.replace(/_/g, " ") ?? "unknown"}`,
          ts: new Date(r.updated_at ?? r.created_at ?? Date.now()),
          read: false,
          href: r.status === "waiting_approval" ? "/dashboard/approvals" : "/dashboard/agent/runs",
        }));

      const combined = [...from_runs, ...from_obs]
        .sort((a, b) => b.ts.getTime() - a.ts.getTime())
        .slice(0, 10);

      setNotifs(combined);
      setLoading(false);
    });
  }, [open]);

  function markAllRead() {
    setNotifs(prev => prev.map(n => ({ ...n, read: true })));
  }

  function markRead(id: string) {
    setNotifs(prev => prev.map(n => n.id === id ? { ...n, read: true } : n));
  }

  const unread = notifs.filter(n => !n.read).length;

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={panelRef}
          key="notif-panel"
          initial={{ opacity: 0, y: -8, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -6, scale: 0.97 }}
          transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
          style={{
            position: "absolute",
            top: "calc(100% + 8px)",
            right: 0,
            zIndex: 300,
            width: 360,
            background: "var(--bg-1)",
            border: "1px solid var(--border-2)",
            borderRadius: "var(--radius-l)",
            boxShadow: "0 24px 50px -12px rgba(0,0,0,0.7), 0 1px 0 rgba(255,255,255,0.05) inset",
            overflow: "hidden",
          }}
        >
          {/* header */}
          <div
            style={{
              display: "flex", alignItems: "center", gap: 8,
              padding: "12px 14px",
              borderBottom: "1px solid var(--border-1)",
            }}
          >
            <Icon.Bell style={{ color: "var(--text-3)", width: 15, height: 15 }} />
            <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text-0)", flex: 1 }}>
              Notifications
            </span>
            {unread > 0 && (
              <span
                style={{
                  fontSize: 10, fontFamily: "var(--mono)",
                  color: "var(--teal)",
                  background: "var(--teal-glow)",
                  border: "1px solid rgba(52,224,187,0.25)",
                  borderRadius: 999, padding: "2px 7px",
                }}
              >
                {unread} new
              </span>
            )}
            {unread > 0 && (
              <button
                onClick={markAllRead}
                style={{
                  fontSize: 11, color: "var(--text-3)", cursor: "pointer",
                  padding: "2px 6px", borderRadius: 5,
                  border: "1px solid var(--border-1)", background: "var(--bg-3)",
                }}
              >
                Mark all read
              </button>
            )}
          </div>

          {/* body */}
          <div style={{ maxHeight: 380, overflowY: "auto" }}>
            {loading && (
              <div style={{ padding: "24px 0", display: "flex", justifyContent: "center" }}>
                <div
                  style={{
                    width: 20, height: 20, border: "2px solid var(--border-2)",
                    borderTopColor: "var(--teal)", borderRadius: "50%",
                    animation: "spin 0.7s linear infinite",
                  }}
                />
              </div>
            )}

            {!loading && notifs.length === 0 && (
              <div style={{ padding: "40px 16px", textAlign: "center" }}>
                <Icon.Bell
                  style={{
                    width: 32, height: 32,
                    color: "var(--text-4)",
                    margin: "0 auto 12px",
                    display: "block",
                  }}
                />
                <div style={{ fontSize: 13, color: "var(--text-2)", marginBottom: 4 }}>
                  No notifications yet
                </div>
                <div style={{ fontSize: 11, color: "var(--text-3)", fontFamily: "var(--mono)" }}>
                  Agent events will appear here
                </div>
              </div>
            )}

            {!loading && notifs.map(n => (
              <NotifRow
                key={n.id}
                notif={n}
                onRead={() => markRead(n.id)}
                onClose={onClose}
              />
            ))}
          </div>

          {/* footer */}
          {notifs.length > 0 && (
            <div
              style={{
                borderTop: "1px solid var(--border-1)",
                padding: "10px 14px",
                display: "flex", justifyContent: "center",
              }}
            >
              <a
                href="/dashboard/agent/runs"
                onClick={onClose}
                style={{
                  fontSize: 12, color: "var(--teal)",
                  textDecoration: "none",
                  display: "flex", alignItems: "center", gap: 4,
                }}
              >
                View all runs <Icon.Arrow style={{ width: 11, height: 11 }} />
              </a>
            </div>
          )}

          <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

// ─── unread badge count export ───────────────────────────────────────────────
// Lets the parent show the amber dot only when there are real unread notifs.
// We expose a lightweight hook for this.

export function useUnreadCount(): number {
  const [count, setCount] = useState(0);

  useEffect(() => {
    async function load() {
      try {
        const [obsRes, runsRes] = await Promise.all([
          fetch("/api/agent/observations?limit=3").then(r => r.ok ? r.json() : null).catch(() => null),
          fetch("/api/agent/runs?limit=4").then(r => r.ok ? r.json() : null).catch(() => null),
        ]);
        const obs = (obsRes?.observations ?? []).length;
        const pending = (runsRes?.runs ?? []).filter(
          (r: any) => r.status === "waiting_approval" || r.status === "error"
        ).length;
        setCount(obs + pending);
      } catch {}
    }
    load();
  }, []);

  return count;
}

// ─── NotifRow ────────────────────────────────────────────────────────────────

function NotifRow({
  notif,
  onRead,
  onClose,
}: {
  notif: Notification;
  onRead: () => void;
  onClose: () => void;
}) {
  const Ic = KIND_ICON[notif.kind];
  const color = KIND_COLOR[notif.kind];

  function handleClick() {
    onRead();
    if (notif.href) { window.location.href = notif.href; onClose(); }
  }

  return (
    <div
      onClick={handleClick}
      style={{
        display: "flex", gap: 12, alignItems: "flex-start",
        padding: "11px 14px",
        cursor: "pointer",
        background: notif.read ? "transparent" : `color-mix(in srgb, ${color} 4%, transparent)`,
        borderBottom: "1px solid var(--border-1)",
        transition: "background 150ms ease",
      }}
      onMouseEnter={e => { (e.currentTarget as HTMLDivElement).style.background = "var(--bg-2)"; }}
      onMouseLeave={e => {
        (e.currentTarget as HTMLDivElement).style.background = notif.read
          ? "transparent"
          : `color-mix(in srgb, ${color} 4%, transparent)`;
      }}
    >
      {/* icon */}
      <div
        style={{
          width: 28, height: 28, borderRadius: "var(--radius-s)", flexShrink: 0,
          display: "grid", placeItems: "center",
          background: `color-mix(in srgb, ${color} 12%, var(--bg-3))`,
          border: `1px solid color-mix(in srgb, ${color} 22%, var(--border-1))`,
          color,
        }}
      >
        <Ic style={{ width: 13, height: 13 }} />
      </div>

      {/* text */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            display: "flex", alignItems: "center", gap: 6,
            marginBottom: 3,
          }}
        >
          <span style={{ fontSize: 12.5, fontWeight: 500, color: "var(--text-0)" }}>
            {notif.title}
          </span>
          {!notif.read && (
            <span
              style={{
                width: 6, height: 6, borderRadius: "50%",
                background: color, flexShrink: 0,
              }}
            />
          )}
          <span style={{ fontSize: 10, color: "var(--text-3)", fontFamily: "var(--mono)", marginLeft: "auto" }}>
            {relativeTime(notif.ts)}
          </span>
        </div>
        <div
          style={{
            fontSize: 12, color: "var(--text-2)", lineHeight: 1.45,
            overflow: "hidden", display: "-webkit-box",
            WebkitLineClamp: 2, WebkitBoxOrient: "vertical",
          }}
        >
          {notif.body}
        </div>
      </div>
    </div>
  );
}
