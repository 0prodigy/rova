"use client";
// GoalSidebar — hover-expansion wrapper around ProductSwitcher.
// Lifts `hovered` state so ProductSwitcher can show/hide labels.
import * as React from "react";
import { ProductSwitcher } from "@/components/ui-primitives/ProductSwitcher";

export function GoalSidebar() {
  const [hovered, setHovered] = React.useState(false);

  return (
    <aside
      className="flex h-screen shrink-0 flex-col border-r border-border transition-[width] duration-150 overflow-hidden"
      style={{
        background: "var(--bg-1)",
        width: hovered ? 240 : 56,
        minWidth: hovered ? 240 : 56,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      aria-label="Main navigation"
    >
      <div className="flex flex-1 flex-col gap-1 overflow-hidden py-2">
        <ProductSwitcher expanded={hovered} />
      </div>
    </aside>
  );
}
