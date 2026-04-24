"use client";

import Link from "next/link";

/**
 * Empty state shown on any handoff-powered dashboard page when
 * preview mode is OFF and no real data exists yet.
 *
 * The real observation feed / analytics / trends / outreach all require
 * an active agent goal, which the user sets up via /onboarding. Until that
 * happens, we show a single consistent call-to-action — no fake numbers,
 * no half-rendered pages.
 */
export function NoGoalEmptyState({
  page,
  note,
}: {
  page: string;
  note?: string;
}) {
  return (
    <div
      style={{
        padding: "80px 48px",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "calc(100vh - 56px)",
        textAlign: "center",
      }}
    >
      <div
        style={{
          width: 56,
          height: 56,
          borderRadius: 16,
          background: "var(--accent-ink)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          marginBottom: 24,
          boxShadow: "0 0 0 1px var(--border)",
        }}
      >
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--accent)" strokeWidth="2">
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      </div>
      <div
        style={{
          fontFamily: "var(--font-display)",
          fontSize: 32,
          lineHeight: 1.2,
          color: "var(--ink-1)",
          marginBottom: 12,
        }}
      >
        {page} is idle
      </div>
      <div
        style={{
          fontFamily: "var(--font-sans)",
          color: "var(--ink-3)",
          fontSize: 15,
          maxWidth: 520,
          marginBottom: 24,
        }}
      >
        {note ??
          "Rova runs against a single active goal. Set one up and the agent will start producing thoughts, actions, and outcomes — visible here in real time."}
      </div>
      <Link
        href="/onboarding"
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 8,
          padding: "10px 18px",
          borderRadius: 10,
          background: "var(--accent)",
          color: "var(--accent-fg)",
          fontFamily: "var(--font-sans)",
          fontWeight: 500,
          fontSize: 14,
          textDecoration: "none",
        }}
      >
        + Activate your first goal
      </Link>
      <div
        style={{
          marginTop: 32,
          fontFamily: "var(--font-mono)",
          fontSize: 11,
          color: "var(--ink-4)",
        }}
      >
        tip · activate a goal from onboarding to start the agent
      </div>
    </div>
  );
}
