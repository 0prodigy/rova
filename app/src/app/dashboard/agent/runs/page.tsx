"use client";
import Link from "next/link";
import { Activity } from "lucide-react";
import { useAgentRuns, AgentRun } from "@/hooks/useAgentRuns";
import { NoGoalEmptyState } from "@/components/dashboard/no-goal-empty";

function statusPill(status: string) {
  const color =
    status === "running"
      ? "var(--teal)"
      : status === "completed"
      ? "var(--text-2)"
      : status === "failed"
      ? "#e55"
      : "var(--text-3)";
  return (
    <span
      style={{
        display: "inline-block",
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 11,
        fontFamily: "var(--mono)",
        background: "var(--bg-3)",
        color,
        border: `1px solid ${color}33`,
        textTransform: "capitalize",
      }}
    >
      {status}
    </span>
  );
}

function RunRow({ run }: { run: AgentRun }) {
  const started = run.started_at
    ? new Date(run.started_at).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";

  const duration =
    run.started_at && run.ended_at
      ? Math.round(
          (new Date(run.ended_at).getTime() - new Date(run.started_at).getTime()) / 1000 / 60
        ) + "m"
      : run.started_at
      ? "running…"
      : "—";

  return (
    <Link
      href={`/dashboard/agent/runs/${run.id}`}
      style={{
        display: "grid",
        gridTemplateColumns: "2fr 120px 100px 80px 80px 60px",
        alignItems: "center",
        gap: 12,
        padding: "12px 18px",
        borderBottom: "1px solid var(--border-1)",
        textDecoration: "none",
        color: "inherit",
        transition: "background 0.1s",
      }}
      onMouseEnter={(e) => (e.currentTarget.style.background = "var(--bg-1)")}
      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
    >
      <div>
        <div
          style={{ fontFamily: "var(--mono)", fontSize: 12, color: "var(--text-1)" }}
        >
          {run.id.slice(0, 8)}…
        </div>
        {run.goal_id && (
          <div style={{ fontSize: 11, color: "var(--text-3)", marginTop: 2 }}>
            goal · {run.goal_id.slice(0, 8)}…
          </div>
        )}
      </div>
      <div>{statusPill(run.status)}</div>
      <div style={{ fontSize: 12, color: "var(--text-2)" }}>{started}</div>
      <div style={{ fontSize: 12, fontFamily: "var(--mono)", color: "var(--text-2)" }}>
        {duration}
      </div>
      <div style={{ fontSize: 12, fontFamily: "var(--mono)", color: "var(--text-2)" }}>
        {run.tokens_used != null ? run.tokens_used.toLocaleString() : "—"}
      </div>
      <div style={{ fontSize: 12, fontFamily: "var(--mono)", color: "var(--text-2)" }}>
        {run.cost_usd != null ? `$${run.cost_usd.toFixed(4)}` : "—"}
      </div>
    </Link>
  );
}

function RunsTable() {
  const { data: runs, loading, error } = useAgentRuns();

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: "center", color: "var(--text-3)", fontSize: 13 }}>
        Loading runs…
      </div>
    );
  }

  if (error) {
    return (
      <NoGoalEmptyState
        page="Agent Runs"
        note={`Could not load runs: ${error}`}
      />
    );
  }

  if (runs.length === 0) {
    return (
      <NoGoalEmptyState
        page="Agent Runs"
        note="Start a goal and Rova's agent will begin executing runs. Each run shows thought → action → outcome traces."
      />
    );
  }

  return (
    <div
      style={{
        border: "1px solid var(--border-1)",
        borderRadius: 12,
        overflow: "hidden",
      }}
    >
      {/* Table header */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "2fr 120px 100px 80px 80px 60px",
          gap: 12,
          padding: "8px 18px",
          background: "var(--bg-1)",
          borderBottom: "1px solid var(--border-1)",
          fontSize: 10.5,
          letterSpacing: "0.12em",
          textTransform: "uppercase",
          color: "var(--text-3)",
          fontWeight: 500,
        }}
      >
        <div>Run ID / Goal</div>
        <div>Status</div>
        <div>Started</div>
        <div>Duration</div>
        <div>Tokens</div>
        <div>Cost</div>
      </div>
      {runs.map((run) => (
        <RunRow key={run.id} run={run} />
      ))}
    </div>
  );
}

export default function AgentRunsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1
          className="font-display text-[28px] font-medium tracking-tight"
          style={{ color: "var(--text-0)" }}
        >
          Agent Runs
        </h1>
        <p className="text-[13px] mt-1" style={{ color: "var(--text-3)" }}>
          Each run is a durable agent execution tied to one of your active goals.
        </p>
      </div>
      <RunsTable />
    </div>
  );
}
