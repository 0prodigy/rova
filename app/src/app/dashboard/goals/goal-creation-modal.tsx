"use client";

/**
 * Legacy goal-creation modal — now a thin redirect shim.
 *
 * Pre-W5-01 this rendered a two-step form with a static quiz. That flow was
 * rejected by the CEO and replaced by the conversational wizard at
 * `/dashboard/goals/new`. Components elsewhere (Shell.tsx, Dashboard.tsx,
 * layout.tsx) still trigger `openGoalModal(preset)` from the UI store; we
 * honour those calls by pushing straight to the wizard with the preset
 * carried as `?goal_type=<preset>`.
 *
 * The modal state in `useUIStore` is kept so the do-not-touch components
 * keep compiling; this component just navigates and closes the modal.
 */

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useUIStore } from "@/stores/ui";

interface Props {
  onClose: () => void;
}

export default function GoalCreationModal({ onClose }: Props) {
  const router = useRouter();
  const preset = useUIStore((s) => s.goalModalPreset);

  useEffect(() => {
    const href = preset
      ? `/dashboard/goals/new?goal_type=${encodeURIComponent(preset)}`
      : "/dashboard/goals/new";
    router.push(href);
    onClose();
    // Intentionally only depends on router + preset at mount time.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}
