"use client";

import { Onboarding } from "@/components/handoff/Onboarding";

export default function OnboardingPage() {
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg-0)", display: "grid", placeItems: "center" }}>
      <Onboarding />
    </div>
  );
}
