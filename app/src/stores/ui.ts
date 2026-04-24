"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

interface UIState {
  sidebarCollapsed: boolean;
  toggleSidebar: () => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  goalModalOpen: boolean;
  goalModalPreset: string | null;
  openGoalModal: (preset?: string | null) => void;
  closeGoalModal: () => void;
}

export const useUIStore = create<UIState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      toggleSidebar: () => set((s) => ({ sidebarCollapsed: !s.sidebarCollapsed })),
      setSidebarCollapsed: (collapsed) => set({ sidebarCollapsed: collapsed }),
      goalModalOpen: false,
      goalModalPreset: null,
      openGoalModal: (preset = null) => set({ goalModalOpen: true, goalModalPreset: preset }),
      closeGoalModal: () => set({ goalModalOpen: false, goalModalPreset: null }),
    }),
    {
      name: "rova-ui-prefs",
      partialize: (s) => ({ sidebarCollapsed: s.sidebarCollapsed }),
    }
  )
);
