"use client";

/**
 * Top nav for /creator. Sibling to JobrightNav; same visual conventions.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS: { href: string; label: string }[] = [
  { href: "/creator", label: "Dashboard" },
  { href: "/creator/composer", label: "Composer" },
  { href: "/creator/calendar", label: "Calendar" },
  { href: "/creator/swipe", label: "Swipe file" },
  { href: "/creator/collabs", label: "Collabs" },
  { href: "/creator/analytics", label: "Analytics" },
  { href: "/creator/settings", label: "Settings" },
];

export default function CreatorNav() {
  const pathname = usePathname();
  return (
    <nav
      data-testid="creator-nav"
      className="sticky top-0 z-30 border-b border-white/10 bg-[var(--bg-1)]/80 backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-7xl items-center gap-6 px-6 py-3">
        <Link href="/creator" className="font-display text-lg tracking-tight">
          <span className="gradient-text">Creator</span>
          <span className="text-[var(--text-3)] text-xs ml-2">by Rova</span>
        </Link>
        <ul className="flex flex-wrap items-center gap-1 text-sm">
          {LINKS.map((l) => {
            const active =
              pathname === l.href ||
              (l.href !== "/creator" && pathname?.startsWith(l.href));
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
