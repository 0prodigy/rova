"use client";

/**
 * Client portion of the shared RunDetail (§4.6).
 *
 * Receives an initial server-fetched snapshot of the agent_runs row and the
 * latest agent_observations rows; subscribes to Supabase Realtime
 * `postgres_changes` for both tables (channel-per-run) so the UI tracks live
 * state, blocked banners, and step log appends without polling.
 *
 * Mutations (pause / resume / cancel) hit /api/runs/[id]/{action} per the
 * Wave 1 W1-T5 contract; on 409 we surface the inline reason from the
 * response body.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/utils/supabase/client";
import type { RealtimeChannel } from "@supabase/supabase-js";

// ── Types matching the baseline (20260501000000_001_baseline.sql) ───────────
// Note: schema canonical names are `goal` and `goal_type`, not `goal_text`/`goal_kind`.

export type AgentRunStatus =
  | "queued"
  | "intake"
  | "planning"
  | "running"
  | "awaiting_tool"
  | "awaiting_human"
  | "blocked"
  | "paused"
  | "done"
  | "failed"
  | "cancelled";

export type AgentWaitReason =
  | "none"
  | "intake"
  | "prereq_fix"
  | "approval"
  | "replan_confirm";

export interface AgentRunRow {
  id: string;
  goal: string | null;
  goal_type: string | null;
  status: AgentRunStatus;
  current_node: string | null;
  current_thought: string | null;
  last_heartbeat_at: string | null;
  wait_reason: AgentWaitReason;
  wait_ref: string | null;
  blocked_reason: string | null;
  tick_count: number;
  total_cost_usd: number | string;
  total_tokens: number;
  plan: unknown;
  state: Record<string, unknown> | null;
  created_at: string;
  updated_at: string;
}

export interface AgentObservationRow {
  id: string;
  run_id: string;
  node_id: string | null;
  kind: string | null;
  thought: string | null;
  action: Record<string, unknown> | null;
  outcome: Record<string, unknown> | null;
  content_json: string | null;
  created_at: string;
}

interface Props {
  runId: string;
  initialRun: AgentRunRow;
  initialObservations: AgentObservationRow[];
}

// ── Status → color group (per advisor; `intake` joins the active blue group) ──
const STATUS_COLORS: Record<AgentRunStatus, string> = {
  done: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  running: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  planning: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  awaiting_tool: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  intake: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  awaiting_human: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  paused: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  blocked: "bg-red-500/15 text-red-300 border-red-500/30",
  failed: "bg-red-500/15 text-red-300 border-red-500/30",
  queued: "bg-white/8 text-[var(--text-2)] border-white/10",
  cancelled: "bg-white/8 text-[var(--text-2)] border-white/10",
};

const TERMINAL: AgentRunStatus[] = ["done", "failed", "cancelled"];

function productLabel(goalType: string | null | undefined): string {
  if (!goalType) return "Generic";
  const t = goalType.toLowerCase();
  if (t === "user_defined") return "Generic";
  if (t.startsWith("creator_") || t === "land_collabs" || t === "f08_instagram_collab") {
    return "Creator";
  }
  if (
    t.startsWith("career") ||
    t === "get_interviews" ||
    t === "f07_linkedin_interview"
  ) {
    return "Career";
  }
  // Best-effort fallback: humanise the enum value.
  return t.charAt(0).toUpperCase() + t.slice(1).replaceAll("_", " ");
}

function relativeAge(iso: string | null | undefined): string {
  if (!iso) return "—";
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "—";
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

function truncate(text: string | null | undefined, max = 100): string {
  if (!text) return "";
  return text.length <= max ? text : text.slice(0, max - 1) + "…";
}

// `plan` may be jsonb — top-level column or `state.plan`. Accept array-of-nodes
// or array-of-strings; render best-effort.
interface PlanNode {
  id: string;
  status?: string;
}

function extractPlan(run: AgentRunRow): PlanNode[] {
  const candidates: unknown[] = [];
  if (run.plan != null) {
    if (Array.isArray(run.plan)) {
      candidates.push(run.plan);
    } else if (typeof run.plan === "object") {
      const planObj = run.plan as Record<string, unknown>;
      if (Array.isArray(planObj.nodes)) candidates.push(planObj.nodes);
      if (Array.isArray(planObj.plan)) candidates.push(planObj.plan);
    }
  }
  if (run.state && typeof run.state === "object") {
    const sp = (run.state as Record<string, unknown>).plan;
    if (Array.isArray(sp)) candidates.push(sp);
  }
  for (const c of candidates) {
    if (Array.isArray(c) && c.length > 0) {
      return (c as unknown[]).map((node, idx) => {
        if (typeof node === "string") return { id: node };
        if (node && typeof node === "object") {
          const n = node as Record<string, unknown>;
          const id =
            (typeof n.id === "string" && n.id) ||
            (typeof n.node_id === "string" && n.node_id) ||
            (typeof n.name === "string" && n.name) ||
            `node_${idx}`;
          const status =
            (typeof n.status === "string" && n.status) ||
            (typeof n.state === "string" && n.state) ||
            undefined;
          return { id, status };
        }
        return { id: `node_${idx}` };
      });
    }
  }
  return [];
}

function obsSummary(obs: AgentObservationRow): string {
  if (obs.thought) return truncate(obs.thought, 120);
  if (obs.content_json) return truncate(obs.content_json, 120);
  if (obs.action) return truncate(JSON.stringify(obs.action), 120);
  if (obs.outcome) return truncate(JSON.stringify(obs.outcome), 120);
  return "";
}

export default function RunDetailClient({ runId, initialRun, initialObservations }: Props) {
  const [run, setRun] = useState<AgentRunRow>(initialRun);
  const [observations, setObservations] =
    useState<AgentObservationRow[]>(initialObservations);
  const [now, setNow] = useState<number>(() => Date.now());

  // Action state
  const [pending, setPending] = useState<null | "pause" | "resume" | "cancel">(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Step log filters + expansion
  const [filterNode, setFilterNode] = useState<string>("");
  const [filterKind, setFilterKind] = useState<string>("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Tick the relative-time displays once per second.
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // ── Realtime: agent_runs (row) + agent_observations (rows) per runId. ─────
  useEffect(() => {
    const supabase = createClient();
    const channels: RealtimeChannel[] = [];

    const runCh = supabase
      .channel(`agent_run:${runId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "agent_runs",
          filter: `id=eq.${runId}`,
        },
        (payload) => {
          const next = payload.new as AgentRunRow | undefined;
          if (next && next.id) {
            setRun((prev) => ({ ...prev, ...next }));
          }
        },
      )
      .subscribe();
    channels.push(runCh);

    const obsCh = supabase
      .channel(`agent_obs:${runId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "agent_observations",
          filter: `run_id=eq.${runId}`,
        },
        (payload) => {
          const row = payload.new as AgentObservationRow | undefined;
          if (!row || !row.id) return;
          setObservations((prev) => {
            if (prev.some((o) => o.id === row.id)) return prev;
            const next = [row, ...prev];
            return next.slice(0, 200);
          });
        },
      )
      .subscribe();
    channels.push(obsCh);

    return () => {
      for (const c of channels) {
        supabase.removeChannel(c);
      }
    };
  }, [runId]);

  // ── Mutation helpers ──────────────────────────────────────────────────────
  const runAction = useCallback(
    async (action: "pause" | "resume" | "cancel") => {
      setPending(action);
      setActionError(null);
      // Optimistic: nudge status so the controls feel responsive.
      const optimistic: Partial<Record<typeof action, AgentRunStatus>> = {
        pause: "paused",
        cancel: "cancelled",
        resume: "running",
      };
      const prevStatus = run.status;
      const nextOptimistic = optimistic[action];
      if (nextOptimistic) {
        setRun((r) => ({ ...r, status: nextOptimistic }));
      }
      try {
        const res = await fetch(`/api/runs/${encodeURIComponent(runId)}/${action}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
        });
        if (!res.ok) {
          let msg = `Error ${res.status}`;
          try {
            const body = await res.json();
            if (typeof body?.error === "string") msg = body.error;
            else if (typeof body?.message === "string") msg = body.message;
          } catch {
            /* ignore */
          }
          // Revert optimistic update.
          setRun((r) => ({ ...r, status: prevStatus }));
          setActionError(msg);
          return;
        }
        // Refetch authoritative row from the API response if present.
        try {
          const body = await res.json();
          if (body?.run && typeof body.run === "object") {
            setRun((r) => ({ ...r, ...(body.run as Partial<AgentRunRow>) }));
          }
        } catch {
          /* response had no body — Realtime will catch up */
        }
      } catch (err) {
        setRun((r) => ({ ...r, status: prevStatus }));
        setActionError(err instanceof Error ? err.message : "Network error");
      } finally {
        setPending(null);
      }
    },
    [run.status, runId],
  );

  // ── Derived view state ────────────────────────────────────────────────────
  const lastActivity = run.last_heartbeat_at ?? run.updated_at;
  const lastActivitySeconds = useMemo(() => {
    if (!lastActivity) return null;
    const then = new Date(lastActivity).getTime();
    if (Number.isNaN(then)) return null;
    return Math.max(0, Math.floor((now - then) / 1000));
  }, [lastActivity, now]);

  const planNodes = useMemo(() => extractPlan(run), [run]);

  const isTerminal = TERMINAL.includes(run.status);
  const canPause = !isTerminal && run.status !== "paused";
  const canResume = ["paused", "blocked", "awaiting_human"].includes(run.status);
  const canCancel = !isTerminal;
  const canReplan = run.status === "blocked";

  const showBlockedBanner = run.blocked_reason != null || run.status === "blocked";
  const showAwaitingBanner =
    run.wait_reason === "approval" ||
    run.wait_reason === "prereq_fix" ||
    run.wait_reason === "intake";

  // Filter the step log for the dropdowns.
  const nodeOptions = useMemo(() => {
    const set = new Set<string>();
    for (const o of observations) {
      if (o.node_id) set.add(o.node_id);
    }
    return Array.from(set).sort();
  }, [observations]);
  const kindOptions = useMemo(() => {
    const set = new Set<string>();
    for (const o of observations) {
      if (o.kind) set.add(o.kind);
    }
    return Array.from(set).sort();
  }, [observations]);

  const filteredObs = useMemo(() => {
    return observations.filter((o) => {
      if (filterNode && o.node_id !== filterNode) return false;
      if (filterKind && o.kind !== filterKind) return false;
      return true;
    });
  }, [observations, filterNode, filterKind]);

  const product = productLabel(run.goal_type);

  return (
    <div className="space-y-6" data-testid="run-detail">
      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <header className="space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h1
              className="font-display text-2xl text-[var(--text-0)] break-words"
              data-testid="run-goal"
            >
              {run.goal ?? "(no goal text)"}
            </h1>
            <p className="text-xs text-[var(--text-3)] mt-1">
              Run {run.id} · created {relativeAge(run.created_at)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span
              className="rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-xs text-[var(--text-2)]"
              data-testid="run-product-badge"
            >
              {product}
            </span>
            <span
              className={`rounded-md border px-2 py-0.5 text-xs font-mono ${STATUS_COLORS[run.status]}`}
              data-testid="run-status-badge"
            >
              {run.status}
            </span>
          </div>
        </div>
      </header>

      {/* ── Live state strip ───────────────────────────────────────────────── */}
      <section
        className="rounded-xl border border-white/8 bg-[var(--bg-2)] px-4 py-3"
        data-testid="run-live-strip"
      >
        <div className="grid grid-cols-1 gap-2 text-sm md:grid-cols-4">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-3)]">
              Current node
            </div>
            <div className="font-mono text-[var(--text-1)]">
              {run.current_node ?? "—"}
            </div>
          </div>
          <div className="md:col-span-2">
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-3)]">
              Thought
            </div>
            <div className="text-[var(--text-1)]">
              {truncate(run.current_thought, 100) || "—"}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-3)]">
              Last activity
            </div>
            <div className="text-[var(--text-1)]">
              {lastActivitySeconds == null
                ? "—"
                : `${lastActivitySeconds}s ago`}
            </div>
            <div className="text-xs text-[var(--text-3)]">
              tick #{run.tick_count}
            </div>
          </div>
        </div>
      </section>

      {/* ── Blocked banner ────────────────────────────────────────────────── */}
      {showBlockedBanner && (
        <section
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3"
          data-testid="run-blocked-banner"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-red-300">
                Blocked
              </div>
              <div className="mt-1 text-sm text-[var(--text-1)] break-words">
                {run.blocked_reason ?? "Run is blocked."}
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <button
                type="button"
                onClick={() => runAction("resume")}
                disabled={pending !== null}
                className="rounded-md bg-[var(--teal-glow)] px-3 py-1 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-dim)]/30 disabled:opacity-50"
              >
                {pending === "resume" ? "Resuming…" : "Force resume"}
              </button>
              <button
                type="button"
                onClick={() => runAction("cancel")}
                disabled={pending !== null || !canCancel}
                className="rounded-md border border-white/10 bg-white/5 px-3 py-1 text-xs text-[var(--text-1)] hover:bg-white/10 disabled:opacity-50"
              >
                {pending === "cancel" ? "Cancelling…" : "Cancel run"}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ── Awaiting-human banner ─────────────────────────────────────────── */}
      {showAwaitingBanner && (
        <section
          className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3"
          data-testid="run-awaiting-banner"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-amber-300">
                Waiting on you
              </div>
              <div className="mt-1 text-sm text-[var(--text-1)]">
                Reason: <span className="font-mono">{run.wait_reason}</span>
                {run.wait_ref && (
                  <span className="ml-2 text-[var(--text-3)]">
                    ref: {run.wait_ref}
                  </span>
                )}
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              {/* Per ADR-031 — placeholder until approval/intake routes ship. */}
              <button
                type="button"
                disabled
                title="Approval / intake deep-link routes ship in a later wave"
                className="rounded-md border border-white/10 bg-white/5 px-3 py-1 text-xs text-[var(--text-3)] disabled:cursor-not-allowed"
              >
                Open (Coming soon)
              </button>
            </div>
          </div>
        </section>
      )}

      {/* ── Plan timeline ─────────────────────────────────────────────────── */}
      <section
        className="rounded-xl border border-white/8 bg-[var(--bg-2)] px-4 py-3"
        data-testid="run-plan"
      >
        <h2 className="text-sm font-semibold text-[var(--text-0)]">Plan</h2>
        {planNodes.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--text-3)]">
            Plan not yet generated.
          </p>
        ) : (
          <ol className="mt-2 space-y-1.5">
            {planNodes.map((node, idx) => {
              const isCurrent = run.current_node === node.id;
              return (
                <li
                  key={`${node.id}-${idx}`}
                  className={`flex items-center justify-between rounded-md border px-2 py-1.5 text-sm ${
                    isCurrent
                      ? "border-[var(--teal-dim)] bg-[var(--teal-glow)]"
                      : "border-white/8 bg-white/5"
                  }`}
                >
                  <span className="font-mono text-[var(--text-1)]">
                    {idx + 1}. {node.id}
                  </span>
                  <span className="text-xs text-[var(--text-3)]">
                    {node.status ?? (isCurrent ? "current" : "—")}
                  </span>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* ── Step log ──────────────────────────────────────────────────────── */}
      <section
        className="rounded-xl border border-white/8 bg-[var(--bg-2)] px-4 py-3"
        data-testid="run-step-log"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[var(--text-0)]">
            Step log{" "}
            <span className="text-xs font-normal text-[var(--text-3)]">
              ({filteredObs.length}/{observations.length})
            </span>
          </h2>
          <div className="flex gap-2 text-xs">
            <select
              value={filterNode}
              onChange={(e) => setFilterNode(e.target.value)}
              className="rounded-md border border-white/10 bg-[var(--bg-1)] px-2 py-1 text-[var(--text-1)]"
            >
              <option value="">All nodes</option>
              {nodeOptions.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
            <select
              value={filterKind}
              onChange={(e) => setFilterKind(e.target.value)}
              className="rounded-md border border-white/10 bg-[var(--bg-1)] px-2 py-1 text-[var(--text-1)]"
            >
              <option value="">All kinds</option>
              {kindOptions.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
          </div>
        </div>
        <ul className="mt-3 max-h-[28rem] divide-y divide-white/5 overflow-y-auto">
          {filteredObs.length === 0 && (
            <li className="py-4 text-center text-sm text-[var(--text-3)]">
              No observations yet.
            </li>
          )}
          {filteredObs.map((o) => {
            const expanded = expandedId === o.id;
            return (
              <li key={o.id} className="py-2 text-sm">
                <button
                  type="button"
                  onClick={() => setExpandedId(expanded ? null : o.id)}
                  className="flex w-full items-start justify-between gap-3 text-left hover:text-[var(--text-0)]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-xs text-[var(--text-3)]">
                      {new Date(o.created_at).toLocaleTimeString()} ·{" "}
                      <span className="font-mono">{o.node_id ?? "—"}</span>
                      {o.kind && (
                        <>
                          {" · "}
                          <span className="font-mono">{o.kind}</span>
                        </>
                      )}
                    </div>
                    <div className="mt-0.5 text-[var(--text-1)] break-words">
                      {obsSummary(o) || (
                        <span className="text-[var(--text-3)]">(no summary)</span>
                      )}
                    </div>
                  </div>
                  <span className="shrink-0 text-xs text-[var(--text-3)]">
                    {expanded ? "▼" : "▶"}
                  </span>
                </button>
                {expanded && (
                  <pre className="mt-2 max-h-80 overflow-auto rounded-md bg-[var(--bg-1)] p-3 text-xs text-[var(--text-2)]">
                    {JSON.stringify(o, null, 2)}
                  </pre>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {/* ── Cost meter ────────────────────────────────────────────────────── */}
      <section
        className="rounded-xl border border-white/8 bg-[var(--bg-2)] px-4 py-3"
        data-testid="run-cost-meter"
      >
        <div className="flex flex-wrap items-center gap-6 text-sm">
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-3)]">
              Cost
            </div>
            <div className="font-mono text-[var(--text-1)]">
              ${Number(run.total_cost_usd ?? 0).toFixed(4)}
            </div>
          </div>
          <div>
            <div className="text-[10px] uppercase tracking-wide text-[var(--text-3)]">
              Tokens
            </div>
            <div className="font-mono text-[var(--text-1)]">
              {(run.total_tokens ?? 0).toLocaleString()}
            </div>
          </div>
        </div>
      </section>

      {/* ── Controls (footer) ─────────────────────────────────────────────── */}
      <footer
        className="sticky bottom-0 -mx-6 border-t border-white/10 bg-[var(--bg-1)]/95 px-6 py-3 backdrop-blur"
        data-testid="run-controls"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-[var(--text-3)]">
            {actionError ? (
              <span className="text-red-300" data-testid="run-action-error">
                {actionError}
              </span>
            ) : (
              <span>Mutations: pause / resume / cancel</span>
            )}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => runAction("pause")}
              disabled={!canPause || pending !== null}
              className="rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-[var(--text-1)] hover:bg-white/10 disabled:opacity-40"
              data-testid="run-pause-btn"
            >
              {pending === "pause" ? "Pausing…" : "Pause"}
            </button>
            <button
              type="button"
              onClick={() => runAction("resume")}
              disabled={!canResume || pending !== null}
              className="rounded-md bg-[var(--teal-glow)] px-3 py-1.5 text-xs font-semibold text-[var(--teal)] hover:bg-[var(--teal-dim)]/30 disabled:opacity-40"
              data-testid="run-resume-btn"
            >
              {pending === "resume" ? "Resuming…" : "Force resume"}
            </button>
            <button
              type="button"
              onClick={() => runAction("cancel")}
              disabled={!canCancel || pending !== null}
              className="rounded-md border border-red-500/30 bg-red-500/10 px-3 py-1.5 text-xs text-red-300 hover:bg-red-500/20 disabled:opacity-40"
              data-testid="run-cancel-btn"
            >
              {pending === "cancel" ? "Cancelling…" : "Cancel"}
            </button>
            <button
              type="button"
              disabled
              title={
                canReplan
                  ? "Replan endpoint ships in a later wave"
                  : "Replan only available when blocked"
              }
              className="rounded-md border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-[var(--text-3)] disabled:cursor-not-allowed"
              data-testid="run-replan-btn"
            >
              Replan (Coming soon)
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
