"use client";

/**
 * Top navigation for the Jobright surface. Sticky, dark, with a teal accent on
 * active link. Mirrors the Linear/Notion sidebar feel.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS: { href: string; label: string }[] = [
  { href: "/jobright", label: "Dashboard" },
  { href: "/jobright/matches", label: "Matches" },
  { href: "/jobright/applications", label: "Tracker" },
  { href: "/jobright/networking", label: "Networking" },
  { href: "/jobright/interview-prep", label: "Interview prep" },
  { href: "/jobright/salary", label: "Salary" },
  { href: "/jobright/digest", label: "Digest" },
  { href: "/jobright/chat", label: "Orion chat" },
  { href: "/jobright/settings", label: "Settings" },
];

export default function JobrightNav() {
  const pathname = usePathname();
  return (
    <nav
      data-testid="jobright-nav"
      className="sticky top-0 z-30 border-b border-white/10 bg-[var(--bg-1)]/80 backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-7xl items-center gap-6 px-6 py-3">
        <Link href="/jobright" className="font-display text-lg tracking-tight">
          <span className="gradient-text">Jobright</span>
          <span className="text-[var(--text-3)] text-xs ml-2">by Rova</span>
        </Link>
        <ul className="flex flex-wrap items-center gap-1 text-sm">
          {LINKS.map((l) => {
            const active =
              pathname === l.href ||
              (l.href !== "/jobright" && pathname?.startsWith(l.href));
            return (
              <li key={l.href}>
                <Link
                  href={l.href}
                  className={`px-3 py-1.5 rounded-md transition-colors ${
                    active
                      ? "bg-[var(--teal-glow)] text-[var(--teal)]"
                      : "text-[var(--text-2)] hover:text-[var(--text-0)] hover:bg-white/5"
                  }`}
                >
                  {l.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
