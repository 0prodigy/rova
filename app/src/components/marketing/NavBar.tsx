// NavBar — sticky marketing nav. RSC-safe (no client state).
import * as React from "react";
import Link from "next/link";
import { Logo } from "./Logo";

const NAV_LINKS = [
  { label: "Products", href: "#products" },
  { label: "Pricing", href: "/pricing" },
  { label: "Docs", href: "#" },
];

export function NavBar() {
  return (
    <header
      className="sticky top-0 z-50 w-full"
      style={{
        background: "rgba(8,9,11,0.80)",
        backdropFilter: "blur(12px)",
        WebkitBackdropFilter: "blur(12px)",
        borderBottom: "1px solid var(--border-1)",
      }}
    >
      <div className="mx-auto flex h-12 max-w-[1280px] items-center justify-between px-6">
        {/* Left: Logo */}
        <Logo />

        {/* Center: nav links */}
        <nav className="hidden gap-6 md:flex">
          {NAV_LINKS.map((l) => (
            <Link
              key={l.label}
              href={l.href}
              className="text-sm text-[var(--text-2)] transition-colors hover:text-[var(--text-0)]"
            >
              {l.label}
            </Link>
          ))}
        </nav>

        {/* Right: Sign in */}
        <Link
          href="/login"
          className="inline-flex h-8 items-center rounded-[2px] border border-border px-3 text-sm font-medium text-[var(--text-1)] transition-colors hover:bg-[var(--bg-3)] hover:text-[var(--text-0)]"
        >
          Sign in
        </Link>
      </div>
    </header>
  );
}
