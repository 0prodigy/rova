"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useUser } from "@/hooks/useUser";
import {
  LayoutDashboard,
  Link as LinkIcon,
  Pencil,
  Check,
  Target,
  Settings,
  Menu,
  X,
  LogOut,
  Bot,
  Activity,
  Gauge,
  CreditCard,
  Users,
  MessageCircleQuestion,
} from "lucide-react";
import { useApprovalCount } from "@/hooks/useApprovals";
import { useActionCenterCount } from "@/hooks/useActionCenter";

// Feature flags — set to true when the owning brief ships the page
const FLAGS = {
  approvalQueue: true,    // brief 32 — shipped
  actionCenter: true,     // T-W5-02 — shipped
  agentRuns: true,        // brief 31 (stub routes created here)
  agentUsage: true,
  f07: true,
  f08: true,
  goalsNew: false,        // brief 33
  settingsMemory: true,
  settingsBilling: true,
};

interface NavItem {
  href: string;
  label: string;
  icon: React.ElementType;
  count?: number;
  comingSoon?: boolean;
}

interface NavSection {
  label: string;
  items: NavItem[];
}

function buildNavSections(
  approvalCount: number,
  questionCount: number
): NavSection[] {
  return [
  {
    label: "Workspace",
    items: [
      { href: "/dashboard", label: "Overview", icon: LayoutDashboard },
      { href: "/dashboard/accounts", label: "Accounts", icon: LinkIcon },
      { href: "/dashboard/compose", label: "Compose", icon: Pencil },
      {
        href: "/dashboard/approvals",
        label: "Approval Queue",
        icon: Check,
        count: approvalCount > 0 ? approvalCount : undefined,
        comingSoon: !FLAGS.approvalQueue,
      },
      {
        href: "/dashboard/action-center",
        label: "Action Center",
        icon: MessageCircleQuestion,
        count: questionCount > 0 ? questionCount : undefined,
        comingSoon: !FLAGS.actionCenter,
      },
    ],
  },
  {
    label: "Goals",
    items: [
      { href: "/dashboard/goals", label: "My Goals", icon: Target },
      {
        href: "/dashboard/goals/f07",
        label: "LinkedIn Interviews",
        icon: Users,
        comingSoon: !FLAGS.f07,
      },
      {
        href: "/dashboard/goals/f08",
        label: "Instagram Collabs",
        icon: Users,
        comingSoon: !FLAGS.f08,
      },
    ],
  },
  {
    label: "Agent",
    items: [
      {
        href: "/dashboard/agent/runs",
        label: "Runs",
        icon: Activity,
        comingSoon: !FLAGS.agentRuns,
      },
      {
        href: "/dashboard/agent/usage",
        label: "Usage",
        icon: Gauge,
        comingSoon: !FLAGS.agentUsage,
      },
    ],
  },
  {
    label: "Settings",
    items: [
      { href: "/dashboard/settings", label: "Settings", icon: Settings },
      {
        href: "/dashboard/settings/billing",
        label: "Billing",
        icon: CreditCard,
        comingSoon: !FLAGS.settingsBilling,
      },
      {
        href: "/dashboard/settings/memory",
        label: "Memory",
        icon: Bot,
        comingSoon: !FLAGS.settingsMemory,
      },
    ],
  },
];
}

function NavLink({
  href,
  label,
  icon: Icon,
  count,
  active,
  comingSoon,
  onClick,
}: NavItem & { active: boolean; onClick?: () => void }) {
  const baseClass =
    "flex items-center gap-[10px] px-[10px] py-2 rounded-lg text-[13px] transition-all duration-150 border";

  if (comingSoon) {
    return (
      <span
        title="Coming soon"
        className={`${baseClass} border-transparent text-[var(--text-4)] cursor-default`}
        aria-disabled="true"
      >
        <Icon size={16} style={{ flexShrink: 0, opacity: 0.4 }} />
        <span>{label}</span>
        <span
          className="ml-auto text-[9px] font-mono uppercase tracking-widest rounded-full px-[5px] py-[1px]"
          style={{ background: "var(--bg-3)", color: "var(--text-4)", letterSpacing: "0.12em" }}
        >
          soon
        </span>
      </span>
    );
  }

  return (
    <Link
      href={href}
      onClick={onClick}
      className={`${baseClass} ${
        active
          ? "border-[rgba(52,224,187,0.18)] text-[var(--text-0)]"
          : "border-transparent text-[var(--text-2)] hover:bg-[var(--bg-2)] hover:text-[var(--text-1)]"
      }`}
      style={
        active
          ? { background: "linear-gradient(180deg, rgba(52,224,187,0.08), rgba(52,224,187,0.02))" }
          : undefined
      }
    >
      <Icon
        size={16}
        style={{
          flexShrink: 0,
          opacity: active ? 1 : 0.7,
          color: active ? "var(--teal)" : undefined,
        }}
      />
      <span>{label}</span>
      {count != null && (
        <span
          className="ml-auto text-[11px] font-mono rounded-full px-[6px] py-[1px]"
          style={{
            background: active ? "var(--teal-glow)" : "var(--bg-3)",
            color: active ? "var(--teal)" : "var(--text-3)",
          }}
        >
          {count}
        </span>
      )}
    </Link>
  );
}

export default function Sidebar() {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { user } = useUser();
  const approvalCount = useApprovalCount();
  const questionCount = useActionCenterCount();
  const NAV_SECTIONS = buildNavSections(approvalCount, questionCount);

  const isActive = (href: string) => {
    if (href === "/dashboard") return pathname === "/dashboard";
    return pathname.startsWith(href);
  };

  const handleSignOut = async () => {
    await fetch("/api/auth/signout", { method: "POST" });
    window.location.href = "/login";
  };

  const displayEmail = user?.email ?? "";
  const displayInitial =
    (
      user?.user_metadata?.display_name ||
      user?.user_metadata?.full_name ||
      displayEmail
    )
      .charAt(0)
      .toUpperCase() || "U";

  const sidebarContent = (
    <div className="flex flex-col h-full overflow-y-auto">
      {/* Brand */}
      <div
        className="flex items-center gap-[10px] px-[10px] py-[20px] mb-[14px]"
        style={{ borderBottom: "1px solid var(--border-1)" }}
      >
        {/* Brand mark — glowing teal circle */}
        <div
          style={{
            width: 28, height: 28, borderRadius: 8, flexShrink: 0, position: "relative",
            background: "linear-gradient(135deg, var(--teal) 0%, var(--teal-dim) 100%)",
            boxShadow: "0 0 24px var(--teal-glow), inset 0 1px 0 rgba(255,255,255,0.3)",
            display: "grid", placeItems: "center",
          }}
        >
          <div style={{
            position: "absolute", inset: 4, borderRadius: 5, background: "var(--bg-0)",
          }} />
          <div style={{
            position: "absolute", width: 10, height: 10, borderRadius: "50%",
            background: "var(--teal)", zIndex: 2,
            boxShadow: "0 0 12px var(--teal)",
          }} />
        </div>
        <div>
          <div
            className="font-display font-semibold text-[18px] tracking-tight"
            style={{ color: "var(--text-0)" }}
          >
            Rova
          </div>
          <div
            className="text-[10px] font-mono uppercase tracking-widest"
            style={{ color: "var(--text-3)", marginTop: 2 }}
          >
            agent · v1
          </div>
        </div>
      </div>

      {/* Nav sections */}
      <nav className="flex-1 px-[14px] flex flex-col gap-[6px]">
        {NAV_SECTIONS.map((section) => (
          <div key={section.label}>
            <div
              className="text-[10px] uppercase tracking-[0.14em] px-[10px] pt-[14px] pb-[6px]"
              style={{ color: "var(--text-3)" }}
            >
              {section.label}
            </div>
            <div className="flex flex-col gap-[2px]">
              {section.items.map((item) => (
                <NavLink
                  key={item.href}
                  {...item}
                  active={isActive(item.href)}
                  onClick={() => setMobileOpen(false)}
                />
              ))}
            </div>
          </div>
        ))}
      </nav>

      {/* Agent status pill */}
      <div className="px-[14px] py-[14px]">
        <div
          className="p-[12px] rounded-[var(--radius-m)]"
          style={{
            border: "1px solid var(--border-1)",
            background: "linear-gradient(180deg, rgba(52,224,187,0.04), rgba(0,0,0,0) 80%)",
          }}
        >
          <div className="flex items-center justify-between mb-[8px]">
            <span
              className="text-[11px] uppercase tracking-[0.1em] font-mono"
              style={{ color: "var(--text-3)" }}
            >
              Agent
            </span>
            <span
              className="text-[9px] uppercase tracking-widest font-semibold rounded-full px-[6px] py-[2px]"
              style={{
                background: "var(--teal-glow)",
                color: "var(--teal)",
                border: "1px solid rgba(52,224,187,0.25)",
              }}
            >
              Active
            </span>
          </div>
          <div className="flex items-center gap-[8px] mb-[8px]">
            <span className="pulse-dot" />
            <span className="text-[13px] font-display" style={{ color: "var(--text-0)" }}>
              Monitoring goals
            </span>
          </div>
        </div>
      </div>

      {/* User footer */}
      <div
        className="px-[14px] py-[12px] flex items-center gap-[10px]"
        style={{ borderTop: "1px solid var(--border-1)" }}
      >
        <div
          className="w-[32px] h-[32px] rounded-full flex items-center justify-center text-[13px] font-semibold shrink-0"
          style={{
            background: "linear-gradient(135deg, var(--amber), var(--amber-dim))",
            color: "#2A1A07",
            border: "1px solid var(--border-2)",
          }}
        >
          {displayInitial}
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[13px] font-medium truncate" style={{ color: "var(--text-0)" }}>
            {user?.user_metadata?.display_name ||
              user?.user_metadata?.full_name ||
              displayEmail.split("@")[0] ||
              "Account"}
          </p>
          {displayEmail && (
            <p className="text-[11px] truncate" style={{ color: "var(--text-3)" }}>
              {displayEmail}
            </p>
          )}
        </div>
        <button
          onClick={handleSignOut}
          className="shrink-0 p-[6px] rounded-lg transition-all duration-150 hover:bg-[var(--bg-3)]"
          style={{ color: "var(--text-3)" }}
          title="Sign out"
          aria-label="Sign out"
        >
          <LogOut size={14} />
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Mobile hamburger */}
      <button
        onClick={() => setMobileOpen(!mobileOpen)}
        className="fixed top-4 left-4 z-50 p-2 rounded-lg lg:hidden cursor-pointer"
        style={{ background: "var(--bg-3)", color: "var(--text-1)", border: "1px solid var(--border-1)" }}
        aria-label="Toggle menu"
      >
        {mobileOpen ? <X size={20} /> : <Menu size={20} />}
      </button>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 lg:hidden"
          style={{ background: "rgba(5,6,8,0.7)" }}
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Mobile drawer */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-[220px] transition-transform duration-200 lg:hidden`}
        style={{
          background: "rgba(8,9,11,0.95)",
          backdropFilter: "blur(10px)",
          borderRight: "1px solid var(--border-1)",
          transform: mobileOpen ? "translateX(0)" : "translateX(-100%)",
        }}
      >
        {sidebarContent}
      </aside>

      {/* Desktop sidebar */}
      <aside
        className="hidden lg:flex lg:flex-col fixed inset-y-0 left-0 w-[220px]"
        style={{
          background: "rgba(8,9,11,0.6)",
          backdropFilter: "blur(10px)",
          borderRight: "1px solid var(--border-1)",
        }}
      >
        {sidebarContent}
      </aside>
    </>
  );
}
