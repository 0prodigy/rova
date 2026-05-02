"use client";
// AgentContextRail — right-side collapsible rail (280px ↔ 40px).
// Contains TokenMeter (zeros until wired), RunTimeline (empty), collapse toggle.
// localStorage-persists collapsed state.
import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { TokenMeter } from "@/components/ui-primitives/TokenMeter";
import { RunTimeline } from "@/components/ui-primitives/RunTimeline";

const STORAGE_KEY = "rova:agent-context-rail:collapsed";

export function AgentContextRail() {
  // Init to false; real value read after hydration to avoid SSR mismatch.
  const [collapsed, setCollapsed] = React.useState(false);

  React.useEffect(() => {
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (stored !== null) setCollapsed(stored === "true");
    } catch {
      // localStorage may be blocked in some environments; ignore.
    }
  }, []);

  const toggle = React.useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STORAGE_KEY, String(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  return (
    <aside
      className="flex h-full flex-col border-l border-border transition-[width] duration-150"
      style={{
        background: "var(--bg-1)",
        width: collapsed ? 40 : 280,
        minWidth: collapsed ? 40 : 280,
        overflow: "hidden",
      }}
      aria-label="Agent context"
    >
      {/* Collapse toggle */}
      <div className="flex h-9 shrink-0 items-center justify-end border-b border-border px-2">
        <button
          type="button"
          onClick={toggle}
          className="flex h-6 w-6 items-center justify-center rounded-[2px] text-muted-foreground transition-colors hover:bg-[var(--bg-3)] hover:text-foreground"
          aria-label={collapsed ? "Expand context rail" : "Collapse context rail"}
        >
          {collapsed ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
        </button>
      </div>

      {!collapsed && (
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-3">
          {/* Token cost meter */}
          <section>
            <div className="mb-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Cost
            </div>
            {/* zeros — real wiring in a later slice */}
            <TokenMeter costUsd={0} tokens={0} />
          </section>

          {/* Run timeline */}
          <section className="flex-1">
            <div className="mb-2 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
              Events
            </div>
            <RunTimeline steps={[]} />
          </section>
        </div>
      )}
    </aside>
  );
}
