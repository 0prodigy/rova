"use client";
// ProductSwitcher — 3-product nav list. Active route = teal left-border.
// Used inside Sidebar. Reads pathname from usePathname for active state.
import * as React from "react";
import { usePathname } from "next/navigation";
import { SidebarItem } from "./Sidebar";

// lucide-react icon imports
import { SearchCode, Briefcase, Settings } from "lucide-react";

type Props = {
  expanded: boolean;
  hitlCounts?: {
    seoAuditor?: number;
    careerOps?: number;
  };
};

const PRODUCTS = [
  {
    href: "/audits",
    label: "SEO Auditor",
    icon: <SearchCode size={16} strokeWidth={1.5} />,
    hitlKey: "seoAuditor" as const,
  },
  {
    href: "/career-ops",
    label: "CareerOps",
    icon: <Briefcase size={16} strokeWidth={1.5} />,
    hitlKey: "careerOps" as const,
  },
  {
    href: "/settings",
    label: "Settings",
    icon: <Settings size={16} strokeWidth={1.5} />,
    hitlKey: undefined,
  },
];

export function ProductSwitcher({ expanded, hitlCounts = {} }: Props) {
  const pathname = usePathname();

  return (
    <>
      {PRODUCTS.map((p) => {
        const isActive =
          pathname === p.href || pathname.startsWith(p.href + "/");
        const badge = p.hitlKey ? (hitlCounts[p.hitlKey] ?? 0) : 0;
        return (
          <SidebarItem
            key={p.href}
            href={p.href}
            icon={p.icon}
            label={p.label}
            expanded={expanded}
            active={isActive}
            badge={badge > 0 ? badge : undefined}
          />
        );
      })}
    </>
  );
}
