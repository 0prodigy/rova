"use client";

import { useParams, useRouter } from "next/navigation";
import { NoGoalEmptyState } from "@/components/dashboard/no-goal-empty";

export default function PostDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = params?.id as string;

  return (
    <NoGoalEmptyState
      page="Post Detail"
      note={`Post ${id} — detail view will populate from the approval queue once the agent produces drafts.`}
    />
  );
}
