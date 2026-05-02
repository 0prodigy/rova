"use client";
// Sidebar — 56px icon rail, expands to 240px on hover or via prop.
// bg-[var(--bg-1)] border-r border-border. Slot for product icons,
// badge counts, settings/profile pin to bottom.
import * as React from "react";

type Props = {
  expanded?: boolean;
  top?: React.ReactNode;
  bottom?: React.ReactNode;
};

export function Sidebar({ expanded: expandedProp, top, bottom }: Props) {
  const [hovered, setHovered] = React.useState(false);
  const isExpanded = expandedProp !== undefined ? expandedProp : hovered;

  return (
    <aside
      className="flex h-screen flex-col border-r border-border transition-[width] duration-150"
      style={{
        background: "var(--bg-1)",
        width: isExpanded ? 240 : 56,
        minWidth: isExpanded ? 240 : 56,
        overflow: "hidden",
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      aria-label="Main navigation"
    >
      <div className="flex flex-1 flex-col gap-1 overflow-hidden py-2">
        {top}
      </div>
      {bottom && (
        <div className="flex flex-col gap-1 border-t border-border py-2">
          {bottom}
        </div>
      )}
    </aside>
  );
}

type NavItemProps = {
  icon: React.ReactNode;
  label: string;
  expanded: boolean;
  active?: boolean;
  badge?: number;
  onClick?: () => void;
  href?: string;
};

export function SidebarItem({
  icon,
  label,
  expanded,
  active,
  badge,
  onClick,
  href,
}: NavItemProps) {
  const cls = [
    "relative flex items-center gap-3 px-3.5 py-2 text-sm transition-colors cursor-pointer select-none",
    active
      ? "text-foreground"
      : "text-muted-foreground hover:text-foreground hover:bg-[var(--bg-3)]",
  ].join(" ");

  const content = (
    <>
      {active && (
        <span
          className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-r-sm"
          style={{ background: "var(--teal)" }}
          aria-hidden
        />
      )}
      <span className="flex h-5 w-5 shrink-0 items-center justify-center">
        {icon}
      </span>
      {expanded && (
        <span className="truncate text-sm font-medium">{label}</span>
      )}
      {badge !== undefined && badge > 0 && (
        <span
          className={[
            "ml-auto flex h-4 min-w-4 items-center justify-center rounded-[2px] px-1",
            "text-[10px] font-medium tabular-nums",
            "bg-[color-mix(in_srgb,var(--amber)_15%,transparent)] text-[var(--amber)]",
          ].join(" ")}
        >
          {badge > 99 ? "99+" : badge}
        </span>
      )}
    </>
  );

  if (href) {
    return (
      <a href={href} className={cls}>
        {content}
      </a>
    );
  }
  return (
    <button type="button" className={cls} onClick={onClick}>
      {content}
    </button>
  );
}
