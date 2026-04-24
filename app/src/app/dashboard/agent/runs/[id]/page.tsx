"use client";
import { use } from "react";
import Link from "next/link";
import { ArrowLeft, Activity } from "lucide-react";
import { useAgentRun } from "@/hooks/useAgentRuns";
import { useAgentObservations, AgentObservation } from "@/hooks/useAgentObservations";
import { NoGoalEmptyState } from "@/components/dashboard/no-goal-empty";
import PendingQuestionsCard from "@/app/dashboard/components/pending-questions-card";

function ObservationRow({ obs }: { obs: AgentObservation }) {
  const pillColor =
    obs.kind === "thought" ? "var(--teal)" : obs.kind === "action" ? "var(--amber)" : "#5c9";
  const body =
    obs.thought ??
    obs.action ??
    (typeof obs.outcome === "object" && obs.outcome
      ? JSON.stringify(obs.outcome).slice(0, 200)
      : String(obs.outcome ?? ""));

  return (
    <div
      style={{
        padding: "12px 16px",
        borderBottom: "1px solid var(--border-1)",
        display: "grid",
        gridTemplateColumns: "90px 1fr 80px 70px",
        alignItems: "start",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span
          style={{
            display: "inline-block",
            padding: "2px 8px",
            borderRadius: 999,
            fontSize: 10.5,
            fontFamily: "var(--mono)",
            background: pillColor + "22",
            color: pillColor,
            border: `1px solid ${pillColor}44`,
            textTransform: "capitalize",
            width: "fit-content",
          }}
        >
          {obs.kind}
        </span>
        {obs.platform && (
          <span style={{ fontSize: 10, color: "var(--text-3)", fontFamily: "var(--mono)" }}>
            {obs.platform}
          </span>
        )}
      </div>
      <div style={{ fontSize: 13, color: "var(--text-1)", lineHeight: 1.55 }}>{body}</div>
      <div style={{ fontSize: 11, fontFamily: "var(--mono)", color: "var(--text-3)" }}>
        {obs.tokens_used != null ? `${obs.tokens_used.toLocaleString()} tok` : ""}
      </div>
      <div style={{ fontSize: 11, fontFamily: "var(--mono)", color: "var(--text-3)" }}>
        {new Date(obs.created_at).toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })}
      </div>
    </div>
  );
}

function RunDetailView({ id }: { id: string }) {
  const { data: run, loading: runLoading, error: runError } = useAgentRun(id);
  const {
    data: observations,
    loading: obsLoading,
    error: obsError,
  } = useAgentObservations({ runId: id, limit: 100 });

  if (runLoading) {
    return (
      <div style={{ padding: 40, textAlign: "center", color: "var(--text-3)", fontSize: 13 }}>
        Loading run…
      </div>
    );
  }

  if (runError || !run) {
    return (
      <NoGoalEmptyState
        page="Run Detail"
        note={runError ?? "Run not found."}
      />
    );
  }

  const started = run.started_at ? new Date(run.started_at).toLocaleString() : "—";
  const ended = run.ended_at ? new Date(run.ended_at).toLocaleString() : "in progress";

  const statusColor =
    run.status === "running"
      ? "var(--teal)"
      : run.status === "completed"
      ? "var(--text-2)"
      : run.status === "failed"
      ? "#e55"
      : "var(--text-3)";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <Link
          href="/dashboard/agent/runs"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            fontSize: 12,
            color: "var(--text-3)",
            textDecoration: "none",
            marginBottom: 12,
          }}
        >
          <ArrowLeft size={13} /> All runs
        </Link>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <h1
            style={{
              fontFamily: "var(--display)",
              fontSize: 24,
              fontWeight: 500,
              color: "var(--text-0)",
              margin: 0,
            }}
          >
            Run
          </h1>
          <span style={{ fontFamily: "var(--mono)", fontSize: 14, color: "var(--text-2)" }}>
            {run.id}
          </span>
          <span
            style={{
              padding: "3px 10px",
              borderRadius: 999,
              fontSize: 11,
              fontFamily: "var(--mono)",
              background: statusColor + "22",
              color: statusColor,
              border: `1px solid ${statusColor}44`,
              textTransform: "capitalize",
            }}
          >
            {run.status}
          </span>
        </div>
      </div>

      {/* Meta strip */}
      <div
        style={{
          display: "flex",
          gap: 24,
          padding: "12px 16px",
          background: "var(--bg-1)",
          border: "1px solid var(--border-1)",
          borderRadius: 10,
          fontSize: 12,
          color: "var(--text-2)",
          fontFamily: "var(--mono)",
          flexWrap: "wrap",
        }}
      >
        <span>started · {started}</span>
        <span>ended · {ended}</span>
        {run.tokens_used != null && <span>tokens · {run.tokens_used.toLocaleString()}</span>}
        {run.cost_usd != null && <span>cost · ${run.cost_usd.toFixed(4)}</span>}
        <span>observations · {run.observation_count}</span>
        {run.goal_id && <span>goal · {run.goal_id.slice(0, 8)}…</span>}
      </div>

      {/* Inline pending questions (Action Center) for this run */}
      <PendingQuestionsCard runId={run.id} />

      {/* Error banner */}
      {run.error_message && (
        <div
          style={{
            padding: "10px 14px",
            background: "rgba(220, 60, 60, 0.08)",
            border: "1px solid rgba(220,60,60,0.3)",
            borderRadius: 8,
            fontSize: 13,
            color: "#e66",
          }}
        >
          {run.error_message}
        </div>
      )}

      {/* Observation list */}
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <Activity size={14} style={{ color: "var(--teal)" }} />
          <span style={{ fontSize: 13, fontWeight: 500, color: "var(--text-1)" }}>
            Observation trace
          </span>
          <span
            style={{
              fontSize: 11,
              color: "var(--text-3)",
              fontFamily: "var(--mono)",
              marginLeft: "auto",
            }}
          >
            newest first · auto-refreshes every 5s
          </span>
        </div>

        <div
          style={{
            border: "1px solid var(--border-1)",
            borderRadius: 12,
            overflow: "hidden",
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "90px 1fr 80px 70px",
              gap: 12,
              padding: "8px 16px",
              background: "var(--bg-1)",
              borderBottom: "1px solid var(--border-1)",
              fontSize: 10.5,
              letterSpacing: "0.1em",
              textTransform: "uppercase",
              color: "var(--text-3)",
              fontWeight: 500,
            }}
          >
            <div>Kind</div>
            <div>Content</div>
            <div>Tokens</div>
            <div>Time</div>
          </div>

          {obsLoading && (
            <div style={{ padding: 24, textAlign: "center", color: "var(--text-3)", fontSize: 13 }}>
              Loading observations…
            </div>
          )}
          {obsError && (
            <div style={{ padding: 24, textAlign: "center", color: "#e66", fontSize: 13 }}>
              {obsError}
            </div>
          )}
          {!obsLoading && !obsError && observations.length === 0 && (
            <div style={{ padding: 32, textAlign: "center", color: "var(--text-3)", fontSize: 13 }}>
              No observations recorded yet for this run.
            </div>
          )}
          {observations.map((obs) => (
            <ObservationRow key={obs.id} obs={obs} />
          ))}
        </div>
      </div>
    </div>
  );
}

export default function AgentRunDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  // Next.js 16 async params: unwrap with React.use()
  const { id } = use(params);
  return <RunDetailView id={id} />;
}
