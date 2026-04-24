"use client";
import { Dashboard } from "@/components/handoff/Dashboard";
import { NoGoalEmptyState } from "@/components/dashboard/no-goal-empty";
import { useAgentObservations } from "@/hooks/useAgentObservations";
import { useAgentAnalytics } from "@/hooks/useAgentAnalytics";
import { useAgentRuns } from "@/hooks/useAgentRuns";
import { useApprovals } from "@/hooks/useApprovals";

export default function DashboardPage() {
  const { data: observations, loading, error } = useAgentObservations({ limit: 6 });
  const { data: runs } = useAgentRuns();
  useAgentAnalytics();
  const { items: approvalItems } = useApprovals({ status: "pending", polling: true });

  if (loading) {
    return <NoGoalEmptyState page="Dashboard" note="Loading agent observations…" />;
  }

  if (error) {
    return (
      <NoGoalEmptyState
        page="Dashboard"
        note="Could not load agent data. Check the rova-agent service is running."
      />
    );
  }

  const hasActiveRun = Array.isArray(runs) && runs.some((r) => r.status === "running" || r.status === "waiting_approval");

  if (!observations || observations.length === 0) {
    if (hasActiveRun) {
      return (
        <NoGoalEmptyState
          page="Dashboard"
          note="Agent run is queued. First thought will appear here within ~30 seconds. If nothing shows after a minute, check the agent logs."
        />
      );
    }
    return <NoGoalEmptyState page="Dashboard" />;
  }

  const formatBody = (raw: unknown): string => {
    if (!raw) return "";
    if (typeof raw === "string") {
      // Try to parse JSON and make it human-readable
      try {
        const parsed = JSON.parse(raw);
        if (parsed.checks) {
          const failed = Object.entries(parsed.checks).filter(([, v]) => !v).map(([k]) => k);
          if (failed.length === 0) return parsed.halt_reason ?? "All preflight checks passed.";
          return `Halted: ${failed.join(", ")}. ${parsed.halt_reason ?? ""}`.trim();
        }
        if (parsed.halt_reason) return parsed.halt_reason;
        if (parsed.summary) return parsed.summary;
        return typeof parsed === "string" ? parsed : JSON.stringify(parsed);
      } catch {
        return raw;
      }
    }
    if (typeof raw === "object") {
      const obj = raw as Record<string, unknown>;
      if (obj.checks) {
        const failed = Object.entries(obj.checks as Record<string, boolean>).filter(([, v]) => !v).map(([k]) => k);
        if (failed.length === 0) return (obj.halt_reason as string) ?? "All preflight checks passed.";
        return `Halted: ${failed.join(", ")}. ${obj.halt_reason ?? ""}`.trim();
      }
      if (obj.summary) return String(obj.summary);
      return JSON.stringify(raw);
    }
    return String(raw);
  };

  const obsProps = observations.map((o) => ({
    kind: o.kind,
    time: new Date(o.created_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    body: formatBody(o.thought ?? o.action ?? o.outcome),
    platform: o.platform ?? "",
    confidence: o.confidence ?? "—",
    linked: "",
  }));

  const approvalsProps = approvalItems.map((item) => ({
    id: item.id,
    platform: item.platform,
    pname: item.target_handle ?? item.action_type,
    body: item.draft_content,
    score: typeof item.action_payload?.predicted_impact === "number"
      ? (item.action_payload.predicted_impact as number)
      : 60,
    run_id: item.run_id,
    action_type: item.action_type,
  }));

  return (
    <Dashboard
      observations={obsProps}
      approvals={approvalsProps.length > 0 ? approvalsProps : undefined}
    />
  );
}
