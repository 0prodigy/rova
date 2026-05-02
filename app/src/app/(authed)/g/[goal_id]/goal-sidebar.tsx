"use client";
// GoalSidebar — Sidebar + ProductSwitcher sharing hover-expansion state.
// The Sidebar manages visual width; ProductSwitcher needs the same bool
// to show/hide labels. We lift the expanded state here.
import * as React from "react";
import { SidebarItem } from "@/components/ui-primitives/Sidebar";
import { ProductSwitcher } from "@/components/ui-primitives/ProductSwitcher";
import { usePathname } from "next/navigation";
import { SearchCode, Briefcase, Settings } from "lucide-react";

const PRODUCTS = [
  {
    href: "/audits",
    label: "SEO Auditor",
    icon: <SearchCode size={16} strokeWidth={1.5} />,
  },
  {
    href: "/career-ops",
    label: "CareerOps",
    icon: <Briefcase size={16} strokeWidth={1.5} />,
  },
  {
    href: "/settings",
    label: "Settings",
    icon: <Settings size={16} strokeWidth={1.5} />,
  },
] as const;

export function GoalSidebar() {
  const [hovered, setHovered] = React.useState(false);
  const pathname = usePathname();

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
        {PRODUCTS.map((p) => {
          const isActive =
            pathname === p.href || pathname.startsWith(p.href + "/");
          return (
            <SidebarItem
              key={p.href}
              href={p.href}
              icon={p.icon}
              label={p.label}
              expanded={hovered}
              active={isActive}
            />
          );
        })}
      </div>
    </aside>
  );
}
