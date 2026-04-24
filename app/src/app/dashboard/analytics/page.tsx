"use client";
import { Analytics } from "@/components/handoff/Analytics";
import { NoGoalEmptyState } from "@/components/dashboard/no-goal-empty";
import { useAgentAnalytics } from "@/hooks/useAgentAnalytics";

export default function AnalyticsPage() {
  const { data, loading, error } = useAgentAnalytics();

  if (loading) {
    return <NoGoalEmptyState page="Analytics" note="Loading analytics data…" />;
  }

  if (error) {
    return (
      <NoGoalEmptyState
        page="Analytics"
        note="Could not load analytics. The agent may not have run yet for your account."
      />
    );
  }

  if (!data) {
    return (
      <NoGoalEmptyState
        page="Analytics"
        note="Performance & learning charts populate after the agent ships its first posts and records first outcomes."
      />
    );
  }

  return <Analytics analytics={data} />;
}
