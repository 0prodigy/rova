/* eslint-disable */
// @ts-nocheck
"use client";

import React, { useEffect, useState } from "react";
import { Sidebar, Topbar } from "@/components/handoff/Shell";
import AuthGuard from "./components/auth-guard";
import { useUIStore } from "@/stores/ui";
import GoalCreationModal from "./goals/goal-creation-modal";

const GOAL_LABELS: Record<string, string> = {
  f07_linkedin_interview: "Get interview calls via LinkedIn",
  f08_instagram_collab: "Land brand collaborations via Instagram",
  grow_followers: "Grow follower count",
  build_authority: "Build thought leadership",
  drive_traffic: "Drive website traffic",
  increase_engagement: "Deepen engagement",
};

function useActiveGoal() {
  const [goal, setGoal] = useState<{ type: string; totalCurrent: number; totalTarget: number; week: number; pace: string } | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const res = await fetch("/api/agent/runs");
        if (!res.ok) return;
        const { runs } = await res.json();
        const active = (runs ?? []).find((r: any) => r.status === "running" || r.status === "waiting_approval");
        if (active) {
          setGoal({
            type: GOAL_LABELS[active.goal_type] ?? active.goal_type,
            totalCurrent: active.tick ?? 0,
            totalTarget: 30,
            week: Math.min(4, Math.ceil((active.tick ?? 0) / 7) + 1),
            pace: active.status === "running" ? "Running" : "Waiting for approval",
          });
        }
      } catch {}
    }
    load();
  }, []);

  return goal;
}

function DashboardShell({ children }: { children: React.ReactNode }) {
  const goal = useActiveGoal();
  const { sidebarCollapsed, goalModalOpen, closeGoalModal } = useUIStore();

  return (
    <>
      <div className={"app" + (sidebarCollapsed ? " sidebar-collapsed" : "")}>
        <Sidebar />
        <div className="main">
          <Topbar goal={goal} />
          {children}
        </div>
      </div>
      {goalModalOpen && <GoalCreationModal onClose={closeGoalModal} />}
    </>
  );
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <DashboardShell>{children}</DashboardShell>
    </AuthGuard>
  );
}
