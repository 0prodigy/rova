"use client";
// CommandBar — Cmd+K overlay. No external dep — ~80-line own implementation.
// bg-[var(--bg-2)] border border-border rounded-[6px] centered modal.
// ↑/↓ navigate, ↵ go, Esc close.
import * as React from "react";
import { useRouter } from "next/navigation";

type Route = {
  label: string;
  href: string;
  description?: string;
};

const ROUTES: Route[] = [
  { label: "SEO Auditor", href: "/audits", description: "View audit history" },
  { label: "New Audit", href: "/", description: "Start a new SEO audit" },
  { label: "CareerOps", href: "/career-ops", description: "Run career pipeline" },
  { label: "Settings", href: "/settings", description: "Keys, billing, account" },
];

type Props = {
  open: boolean;
  onClose: () => void;
};

export function CommandBar({ open, onClose }: Props) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [active, setActive] = React.useState(0);
  const inputRef = React.useRef<HTMLInputElement>(null);

  const filtered = React.useMemo(() => {
    if (!query.trim()) return ROUTES;
    const q = query.toLowerCase();
    return ROUTES.filter(
      (r) =>
        r.label.toLowerCase().includes(q) ||
        r.href.toLowerCase().includes(q) ||
        r.description?.toLowerCase().includes(q),
    );
  }, [query]);

  // Reset on open
  React.useEffect(() => {
    if (open) {
      setQuery("");
      setActive(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [open]);

  // Clamp active index when filtered list shrinks
  React.useEffect(() => {
    setActive((prev) => Math.min(prev, Math.max(0, filtered.length - 1)));
  }, [filtered.length]);

  const navigate = React.useCallback(
    (href: string) => {
      onClose();
      router.push(href);
    },
    [onClose, router],
  );

  const onKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (e.key === "Escape") {
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActive((prev) => Math.min(prev + 1, filtered.length - 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActive((prev) => Math.max(prev - 1, 0));
      } else if (e.key === "Enter" && filtered[active]) {
        navigate(filtered[active].href);
      }
    },
    [active, filtered, navigate, onClose],
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[15vh]"
      aria-modal
    >
      {/* Backdrop */}
      <div
        className="absolute inset-0 bg-black/50"
        aria-hidden
        onClick={onClose}
      />
      {/* Modal */}
      <div
        className="relative z-10 w-full max-w-lg rounded-[6px] border border-border overflow-hidden shadow-[0_20px_50px_-20px_rgba(0,0,0,0.7)]"
        style={{ background: "var(--bg-2)" }}
      >
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder="Search routes…"
          className="w-full border-b border-border bg-transparent px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none"
          aria-label="Command search"
        />
        {filtered.length > 0 ? (
          <ul role="listbox" className="max-h-64 overflow-y-auto py-1">
            {filtered.map((r, i) => (
              <li
                key={r.href}
                role="option"
                aria-selected={i === active}
                className={[
                  "flex cursor-pointer items-center justify-between px-4 py-2 text-sm transition-colors",
                  i === active
                    ? "bg-[var(--bg-3)] text-foreground"
                    : "text-foreground hover:bg-[var(--bg-3)]",
                ].join(" ")}
                onMouseEnter={() => setActive(i)}
                onClick={() => navigate(r.href)}
              >
                <span className="font-medium">{r.label}</span>
                {r.description && (
                  <span className="ml-4 text-xs text-muted-foreground">
                    {r.description}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <div className="px-4 py-3 text-sm text-muted-foreground">
            No results
          </div>
        )}
        <div className="border-t border-border px-4 py-1.5 text-[10px] text-muted-foreground">
          ↑↓ navigate · ↵ go · Esc close
        </div>
      </div>
    </div>
  );
}

// Hook to wire Cmd+K / Ctrl+K globally at a page level.
export function useCommandBar() {
  const [open, setOpen] = React.useState(false);

  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, []);

  return { open, setOpen };
}
