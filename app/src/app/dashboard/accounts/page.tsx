"use client";
// T-P0: Accounts page — platform adapter tiles land in P5 (ADR-021).
// Platform adapter tiles land in P5 as accelerator capabilities (ADR-031).
// Full rebuild in P2 (Claude design skill, ADR-030).
// Showing "Coming soon" per PRINCIPLES.md §3.

export default function AccountsPage() {
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="page-title">Connected Accounts</div>
          <div className="page-sub">
            Platform integrations that speed up your goals — never required.
          </div>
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
        Coming soon — platform connections will be available in a future release.
      </div>
    </div>
  );
}
