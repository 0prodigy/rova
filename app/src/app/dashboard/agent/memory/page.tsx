"use client";
import { NoGoalEmptyState } from "@/components/dashboard/no-goal-empty";

export default function MemoryPage() {
  return (
    <NoGoalEmptyState
      page="Memory"
      note="The agent starts adding corrections and outcome-indexed learnings here as soon as you approve or reject its first drafts."
    />
  );
}
