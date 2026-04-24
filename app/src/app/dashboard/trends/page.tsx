"use client";
import { NoGoalEmptyState } from "@/components/dashboard/no-goal-empty";

export default function TrendsPage() {
  return (
    <NoGoalEmptyState
      page="Trends"
      note="Trend signals light up once an active goal scopes which platforms and topics the agent should watch."
    />
  );
}
