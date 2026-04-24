/* eslint-disable */
// @ts-nocheck
"use client";
import React, { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Icon } from "./Icons";
import { UserAvatarMenu } from "@/components/dashboard/user-avatar-menu";
import { useApprovalCount } from "@/hooks/useApprovals";
import { useUIStore } from "@/stores/ui";

function useAgentStatus() {
  const [status, setStatus] = useState({ hasRun: false, isActive: false, lastThought: null, goalType: null });
  useEffect(() => {
    async function load() {
      try {
        const [runsRes, obsRes] = await Promise.all([
          fetch("/api/agent/runs").then(r => r.ok ? r.json() : null).catch(() => null),
          fetch("/api/agent/observations?limit=1").then(r => r.ok ? r.json() : null).catch(() => null),
        ]);
        const runs = runsRes?.runs ?? [];
        const activeRun = runs.find(r => r.status === "running" || r.status === "waiting_approval");
        const lastObs = (obsRes?.observations ?? [])[0];
        setStatus({ hasRun: runs.length > 0, isActive: !!activeRun, lastThought: lastObs?.thought ?? lastObs?.action ?? null, goalType: activeRun?.goal_type ?? runs[0]?.goal_type ?? null });
      } catch {}
    }
    load();
    const id = setInterval(load, 15000);
    return () => clearInterval(id);
  }, []);
  return status;
}

const GOAL_LABELS = { f07_linkedin_interview: "LinkedIn interviews", f08_instagram_collab: "Instagram collabs" };

export function Sidebar() {
  const pathname = usePathname();
  const approvalCount = useApprovalCount();
  const agent = useAgentStatus();
  const { sidebarCollapsed: c, toggleSidebar } = useUIStore();

  const isActive = (href) => href === "/dashboard" ? pathname === "/dashboard" : pathname.startsWith(href);

  const NAV = [
    { id: "dashboard", label: "Dashboard", icon: "Dashboard", href: "/dashboard" },
    { id: "goals", label: "Goals", icon: "Trend", href: "/dashboard/goals" },
    { id: "queue", label: "Approval queue", icon: "Queue", count: approvalCount, href: "/dashboard/approvals" },
    { id: "chat", label: "Chat with agent", icon: "Outreach", href: "/dashboard/agent/chat" },
    { id: "outreach", label: "Outreach", icon: "Outreach", href: "/dashboard/outreach" },
    { id: "analytics", label: "Analytics", icon: "Analytics", href: "/dashboard/analytics" },
  ];
  const AGENT_NAV = [
    { id: "runs", label: "Runs", icon: "Analytics", href: "/dashboard/agent/runs" },
    { id: "memory", label: "Memory", icon: "Brain", href: "/dashboard/agent/memory" },
    { id: "settings", label: "Settings", icon: "Settings", href: "/dashboard/settings" },
  ];

  const renderNav = (n) => {
    const Ic = Icon[n.icon];
    const active = isActive(n.href);
    return (
      <div key={n.id} className="nav-item-wrap">
        <Link href={n.href} className={"nav-item " + (active ? "active" : "")}>
          <Ic className="ico" />
          {!c && <span>{n.label}</span>}
          {!c && n.count > 0 && <span className="count">{n.count}</span>}
        </Link>
        {c && <span className="nav-tooltip">{n.label}{n.count ? ` (${n.count})` : ""}</span>}
      </div>
    );
  };

  return (
    <aside className={"sidebar" + (c ? " collapsed" : "")}>
      <div className="brand">
        <div className="brand-mark" />
        {!c && <div className="brand-text"><div className="brand-name">Rova</div><div className="brand-sub">agent · v1.2</div></div>}
      </div>
      {!c && <div className="nav-section-label">Workspace</div>}
      {NAV.map(renderNav)}
      {!c && <div className="nav-section-label">Agent</div>}
      {AGENT_NAV.map(renderNav)}

      <div className="sidebar-bottom">
        {!c ? (
          <div className="agent-state">
            <div className="agent-state-content">
              <div className="row" style={{ justifyContent: "space-between", marginBottom: 8 }}>
                <span className="label">Status</span>
                <span className={`pill ${agent.isActive ? "teal" : ""}`} style={{ padding: "2px 6px", fontSize: 9 }}>
                  {agent.isActive ? "Active" : agent.hasRun ? "Paused" : "Idle"}
                </span>
              </div>
              <div className="row gap-8" style={{ marginBottom: 10 }}>
                <span className="pulse-dot" />
                <span className="val">
                  {agent.isActive ? `Working on ${GOAL_LABELS[agent.goalType] ?? "goal"}` : agent.hasRun ? `Last goal: ${GOAL_LABELS[agent.goalType] ?? agent.goalType}` : "Waiting for first goal"}
                </span>
              </div>
              <div className="mono" style={{ fontSize: 11, color: "var(--text-3)", lineHeight: 1.5 }}>
                {agent.lastThought ? <>{agent.lastThought.slice(0, 60)}{agent.lastThought.length > 60 ? "\u2026" : ""}</> : agent.hasRun ? <>agent has run</>  : <>activate a goal to start</>}
              </div>
            </div>
          </div>
        ) : (
          <div className="agent-state" title={agent.isActive ? "Agent active" : "Idle"}>
            <span className="pulse-dot" style={{ opacity: agent.isActive ? 1 : 0.35 }} />
          </div>
        )}
        <div className="toggle-row">
          <button className="sidebar-toggle" onClick={toggleSidebar} title={c ? "Expand" : "Collapse"}>
            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" style={{ transform: c ? "rotate(180deg)" : "rotate(0deg)", transition: "transform 240ms ease" }}><path d="m10 4-4 4 4 4" /></svg>
          </button>
        </div>
      </div>
    </aside>
  );
}

/* ── Search Palette ── */
const SEARCH_PAGES = [
  { label: "Dashboard", href: "/dashboard", cat: "Pages" },
  { label: "Goals", href: "/dashboard/goals", cat: "Pages" },
  { label: "Approval Queue", href: "/dashboard/approvals", cat: "Pages" },
  { label: "Chat with Agent", href: "/dashboard/agent/chat", cat: "Pages" },
  { label: "Outreach", href: "/dashboard/outreach", cat: "Pages" },
  { label: "Analytics", href: "/dashboard/analytics", cat: "Pages" },
  { label: "Agent Runs", href: "/dashboard/agent/runs", cat: "Pages" },
  { label: "Memory", href: "/dashboard/agent/memory", cat: "Pages" },
  { label: "Settings", href: "/dashboard/settings", cat: "Pages" },
  { label: "Create a new goal", href: "/dashboard/goals", cat: "Actions" },
  { label: "Draft a post", href: "/dashboard/agent/chat", cat: "Actions" },
];

function SearchPalette({ open, onClose }) {
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const ref = useRef(null);
  const router = useRouter();

  useEffect(() => { if (open) { setQuery(""); setSel(0); setTimeout(() => ref.current?.focus(), 50); } }, [open]);
  if (!open) return null;

  const q = query.toLowerCase();
  const results = SEARCH_PAGES.filter(i => !q || i.label.toLowerCase().includes(q));
  const grouped = {};
  results.forEach(r => { (grouped[r.cat] ??= []).push(r); });

  const onKey = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setSel(s => Math.min(s + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
    else if (e.key === "Enter" && results[sel]) { router.push(results[sel].href); onClose(); }
    else if (e.key === "Escape") onClose();
  };

  let idx = -1;
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 100, background: "rgba(0,0,0,0.6)", backdropFilter: "blur(4px)", display: "grid", placeItems: "start center", paddingTop: "15vh" }}>
      <div onClick={e => e.stopPropagation()} style={{ width: "100%", maxWidth: 520, background: "var(--bg-1)", border: "1px solid var(--border-2)", borderRadius: 16, overflow: "hidden", boxShadow: "var(--shadow-2)" }}>
        <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--border-1)", display: "flex", alignItems: "center", gap: 10 }}>
          <Icon.Search style={{ width: 16, height: 16, color: "var(--text-3)", flexShrink: 0 }} />
          <input ref={ref} value={query} onChange={e => { setQuery(e.target.value); setSel(0); }} onKeyDown={onKey} placeholder="Search pages, actions\u2026" style={{ flex: 1, background: "transparent", border: "none", outline: "none", fontSize: 14, color: "var(--text-0)" }} />
          <span className="mono" style={{ fontSize: 10, color: "var(--text-4)", background: "var(--bg-3)", padding: "2px 6px", borderRadius: 4 }}>ESC</span>
        </div>
        <div style={{ maxHeight: 360, overflowY: "auto", padding: "8px 0" }}>
          {Object.entries(grouped).map(([cat, items]) => (
            <div key={cat}>
              <div style={{ padding: "8px 16px 4px", fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", color: "var(--text-4)" }}>{cat}</div>
              {items.map(item => { idx++; const isSel = idx === sel; const i = idx; return (
                <div key={item.label} onClick={() => { router.push(item.href); onClose(); }} onMouseEnter={() => setSel(i)}
                  style={{ padding: "8px 16px", cursor: "pointer", fontSize: 13, color: isSel ? "var(--text-0)" : "var(--text-2)", background: isSel ? "var(--bg-3)" : "transparent" }}>{item.label}</div>
              ); })}
            </div>
          ))}
          {!results.length && <div style={{ padding: "24px 16px", textAlign: "center", color: "var(--text-3)", fontSize: 13 }}>No results</div>}
        </div>
      </div>
    </div>
  );
}

/* ── Notifications Dropdown ── */
function NotificationsDropdown({ open, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = (e) => { if (ref.current && !ref.current.contains(e.target)) onClose(); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open, onClose]);
  if (!open) return null;

  return (
    <div ref={ref} style={{ position: "absolute", top: "100%", right: 0, marginTop: 8, width: 340, background: "var(--bg-1)", border: "1px solid var(--border-2)", borderRadius: 14, boxShadow: "var(--shadow-2)", zIndex: 50, overflow: "hidden" }}>
      <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border-1)" }}>
        <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-0)" }}>Notifications</span>
      </div>
      <div style={{ padding: "32px 16px", textAlign: "center" }}>
        <Icon.Bell style={{ width: 24, height: 24, color: "var(--text-4)", margin: "0 auto 10px" }} />
        <div style={{ fontSize: 13, color: "var(--text-3)", marginBottom: 4 }}>No notifications yet</div>
        <div style={{ fontSize: 11, color: "var(--text-4)", lineHeight: 1.5 }}>Notifications appear here when the agent takes actions.</div>
      </div>
    </div>
  );
}

/* ── Topbar ── */
export function Topbar({ goal, onOnboard }) {
  const pct = goal ? Math.round((goal.totalCurrent / goal.totalTarget) * 100) : 0;
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const { openGoalModal } = useUIStore();

  useEffect(() => {
    const h = (e) => { if ((e.metaKey || e.ctrlKey) && e.key === "k") { e.preventDefault(); setSearchOpen(true); } };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, []);

  return (
    <div className="topbar">
      {goal ? (
        <>
          <div className="goal-chip"><div className="orbit" /><div><div className="g-title">{goal.type}</div><div className="g-meta">Week {goal.week} · {goal.totalCurrent.toLocaleString()} / {goal.totalTarget.toLocaleString()} followers</div></div></div>
          <div className="topbar-progress"><div className="fill" style={{ width: pct + "%" }} /></div>
          <div className="mono" style={{ fontSize: 11, color: "var(--text-3)" }}>{pct}% · {goal.pace}</div>
        </>
      ) : (
        <div className="mono" style={{ fontSize: 11, color: "var(--text-3)", flex: 1 }}>no active goal · activate one to start the agent</div>
      )}
      <div className="topbar-right">
        <button className="btn ghost sm" onClick={() => openGoalModal()}>
          <Icon.Plus /> New goal
        </button>
        <button className="icon-btn" title="Search (\u2318K)" onClick={() => setSearchOpen(true)}><Icon.Search /></button>
        <div style={{ position: "relative" }}>
          <button className="icon-btn" title="Notifications" onClick={() => setNotifOpen(o => !o)}>
            <Icon.Bell />
            <span style={{ position: "absolute", top: 7, right: 7, width: 6, height: 6, borderRadius: "50%", background: "var(--amber)" }} />
          </button>
          <NotificationsDropdown open={notifOpen} onClose={() => setNotifOpen(false)} />
        </div>
        <UserAvatarMenu />
      </div>
      <SearchPalette open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  );
}
