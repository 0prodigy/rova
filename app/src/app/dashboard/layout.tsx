/* eslint-disable */
// @ts-nocheck
"use client";

import React from "react";
import AuthGuard from "./components/auth-guard";
import { useUIStore } from "@/stores/ui";
import GoalCreationModal from "./goals/goal-creation-modal";

function DashboardShell({ children }: { children: React.ReactNode }) {
  const { goalModalOpen, closeGoalModal } = useUIStore();

  return (
    <>
      <div className="app">
        <div className="main">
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
