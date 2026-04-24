"use client";
// T-P0: Insights page — full rebuild planned in P2 (ADR-021).
// Full rebuild planned in P2 with Claude design skill (ADR-030).
// Showing "Coming soon" per PRINCIPLES.md §3 feature-completeness rule.

export default function InsightsPage() {
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Insights</div>
          <div className="page-sub">Platform analytics and performance metrics.</div>
        </div>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          minHeight: 320,
          color: "var(--text-3)",
          fontSize: 15,
        }}
      >
        Coming soon — platform analytics will be available in a future release.
      </div>
    </div>
  );
}
