// Features grid — 6 tiles with Lucide icons. RSC-safe.
import * as React from "react";

type Feature = {
  icon: string; // SVG path
  title: string;
  body: string;
};

const FEATURES: Feature[] = [
  {
    icon: "M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z",
    title: "Live HITL surface",
    body: "Human-in-the-loop gates rendered from JSON Schema. Pause, review, and approve any agent decision before it ships.",
  },
  {
    icon: "M4 5a1 1 0 011-1h14a1 1 0 011 1v2a1 1 0 01-1 1H5a1 1 0 01-1-1V5zM4 13a1 1 0 011-1h6a1 1 0 011 1v6a1 1 0 01-1 1H5a1 1 0 01-1-1v-6zM16 13a1 1 0 011-1h2a1 1 0 011 1v6a1 1 0 01-1 1h-2a1 1 0 01-1-1v-6z",
    title: "Dynamic UI from JSON specs",
    body: "Every product surface is generated at runtime from a spec the agent writes. No hardcoded dashboards.",
  },
  {
    icon: "M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10",
    title: "Multi-product factory",
    body: "Drop a directory under products/ and ship a new domain product in days. The engine runs them all.",
  },
  {
    icon: "M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z",
    title: "Razorpay-billed",
    body: "Subscriptions and one-off plans wired end-to-end. Webhook-driven status reconciliation, HMAC-verified.",
  },
  {
    icon: "M15 7a2 2 0 012 2m4 0a6 6 0 01-7.743 5.743L11 17H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z",
    title: "Bring your own LLM key",
    body: "Encrypt at rest with pgp_sym_encrypt. Supports Anthropic, OpenAI, and Gemini. Per-key daily USD cap.",
  },
  {
    icon: "M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z",
    title: "Single-tenant, your data",
    body: "Row-level security across every table. Your instance, your Postgres, your keys. No multi-tenant data leakage.",
  },
];

function FeatureIcon({ path }: { path: string }) {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ color: "var(--teal)", flexShrink: 0 }}
    >
      <path d={path} />
    </svg>
  );
}

export function Features() {
  return (
    <section
      className="border-t border-border"
      style={{ background: "var(--bg-1)" }}
    >
      <div className="mx-auto max-w-[1280px] px-6 py-20">
        {/* Section heading */}
        <div className="mb-10">
          <span className="text-xs font-medium uppercase tracking-widest text-[var(--text-3)]">
            Capabilities
          </span>
          <h2 className="mt-2 text-[22px] font-semibold leading-snug text-[var(--text-0)]">
            Every piece you need. Nothing you don&apos;t.
          </h2>
        </div>

        <div className="stagger grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map((f) => (
            <div
              key={f.title}
              className="flex flex-col gap-3 rounded-[2px] border border-border bg-[var(--bg-2)] p-4"
            >
              <FeatureIcon path={f.icon} />
              <div>
                <div className="text-sm font-semibold text-[var(--text-0)]">
                  {f.title}
                </div>
                <div className="mt-1 text-[13px] leading-[1.55] text-[var(--text-2)]">
                  {f.body}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
