// /pricing — dedicated pricing page with plan cards + feature comparison.
// Subscribes wire to POST /api/razorpay/checkout (see PricingCards for
// the client logic). Anon click → /login?next=/pricing.
import * as React from "react";
import type { Metadata } from "next";
import { PricingCards } from "@/components/marketing/PricingCards";
import { PLANS } from "@/lib/marketing-content";

export const metadata: Metadata = {
  title: "Pricing — Rova",
  description:
    "Free, Pro Monthly (₹1,499/mo), and Pro Annual (₹14,999/yr). Unlimited runs, BYOK, and more.",
};

// Feature comparison rows
type FeatureRow = {
  feature: string;
  free: string;
  pro: string;
  annual: string;
};

const COMPARISON: FeatureRow[] = [
  { feature: "Agent runs / month", free: "5", pro: "Unlimited", annual: "Unlimited" },
  { feature: "SEO Auditor", free: "Yes", pro: "Yes", annual: "Yes" },
  { feature: "CareerOps", free: "No", pro: "Yes", annual: "Yes" },
  { feature: "Bring your own LLM key", free: "No", pro: "Yes", annual: "Yes" },
  { feature: "pgvector shared memory", free: "No", pro: "Yes", annual: "Yes" },
  { feature: "HITL gates", free: "Yes", pro: "Yes", annual: "Yes" },
  { feature: "Live dashboard", free: "Yes", pro: "Yes", annual: "Yes" },
  { feature: "Priority email support", free: "No", pro: "Yes", annual: "Yes" },
  { feature: "Early access to new products", free: "No", pro: "No", annual: "Yes" },
  { feature: "Self-host option", free: "Yes", pro: "Yes", annual: "Yes" },
];

function Cell({ val, highlight }: { val: string; highlight?: boolean }) {
  const isYes = val === "Yes";
  const isNo = val === "No";
  return (
    <td
      className="px-4 py-2.5 text-center text-[13px] font-mono tabular-nums"
      style={{
        color: isYes
          ? "var(--teal)"
          : isNo
          ? "var(--text-4)"
          : highlight
          ? "var(--text-0)"
          : "var(--text-1)",
      }}
    >
      {isYes ? "✓" : isNo ? "—" : val}
    </td>
  );
}

export default function PricingPage() {
  const planNames = PLANS.map((p) => p.name);

  return (
    <div className="mx-auto max-w-[1280px] px-6 pb-24 pt-16">
      {/* Header */}
      <div className="mb-12 text-center">
        <span className="font-mono text-[11px] font-medium uppercase tracking-widest text-[var(--text-3)]">
          Pricing
        </span>
        <h1
          className="mt-3 text-[32px] font-semibold leading-tight text-[var(--text-0)]"
          style={{ letterSpacing: "-0.02em" }}
        >
          Simple, transparent plans.
        </h1>
        <p className="mx-auto mt-3 max-w-md text-[15px] text-[var(--text-2)]">
          Start free, upgrade when you ship. No hidden fees. Cancel anytime
          from your Razorpay dashboard.
        </p>
      </div>

      {/* Plan cards */}
      <PricingCards showAll />

      {/* Feature comparison table */}
      <div className="mt-16">
        <h2 className="mb-6 text-[15px] font-semibold text-[var(--text-1)]">
          Full comparison
        </h2>
        <div className="overflow-x-auto rounded-[2px] border border-border">
          <table className="min-w-full text-xs">
            <thead>
              <tr className="border-b border-border">
                <th
                  scope="col"
                  className="px-4 py-3 text-left text-[11px] font-medium uppercase tracking-wide text-[var(--text-3)]"
                >
                  Feature
                </th>
                {planNames.map((n, i) => (
                  <th
                    key={n}
                    scope="col"
                    className="px-4 py-3 text-center text-[11px] font-medium uppercase tracking-wide"
                    style={{
                      color: i === 1 ? "var(--teal)" : "var(--text-3)",
                    }}
                  >
                    {n}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-1)]">
              {COMPARISON.map((row) => (
                <tr
                  key={row.feature}
                  className="hover:bg-[var(--bg-3)] transition-colors"
                >
                  <td className="px-4 py-2.5 text-[13px] text-[var(--text-2)]">
                    {row.feature}
                  </td>
                  <Cell val={row.free} />
                  <Cell val={row.pro} highlight />
                  <Cell val={row.annual} />
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Enterprise note */}
      <div
        className="mt-10 rounded-[2px] border border-dashed border-border p-6 text-center"
      >
        <p className="text-[13px] text-[var(--text-2)]">
          Need more?{" "}
          <a
            href="mailto:sales@rova.run?subject=Enterprise%20inquiry"
            className="text-[var(--teal)] hover:underline"
          >
            Contact sales
          </a>{" "}
          for an enterprise quote — custom workloads, SLA, and dedicated
          infrastructure.
        </p>
      </div>
    </div>
  );
}
