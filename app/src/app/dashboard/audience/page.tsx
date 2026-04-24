"use client";
import { NoGoalEmptyState } from "@/components/dashboard/no-goal-empty";

export default function AudiencePage() {
  return (
    <NoGoalEmptyState
      page="Audience"
      note="Audience intelligence ramps up over the first ~14 days of agent activity as it learns what your audience responds to."
    />
  );
}
