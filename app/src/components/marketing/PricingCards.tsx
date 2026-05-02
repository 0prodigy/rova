// PricingCards — plan cards used on landing teaser + /pricing page.
// Subscribe buttons are client-side (fetch → redirect). Anon → /login.
"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { PLANS } from "@/lib/marketing-content";
import type { Plan } from "@/lib/marketing-content";

// Re-export for backward compat (pricing page imports PLANS from here)
export { PLANS } from "@/lib/marketing-content";
export type { Plan } from "@/lib/marketing-content";

function CheckIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ color: "var(--teal)", flexShrink: 0 }}
    >
      <polyline points="20 6 9 17 4 12" />
    </svg>
  );
}

function PlanCard({ plan }: { plan: Plan }) {
  const router = useRouter();
  const [loading, setLoading] = React.useState(false);

  async function handleSubscribe() {
    // Anon check: if there's no session the API will 401, redirect to login
    setLoading(true);
    try {
      const res = await fetch("/api/razorpay/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ plan_slug: plan.slug }),
      });

      if (res.status === 401) {
        router.push("/login?next=/pricing");
        return;
      }

      if (!res.ok) {
        const body = (await res.json()) as { error?: string };
        alert(body.error ?? "Checkout failed. Please try again.");
        return;
      }

      const data = (await res.json()) as { checkout_url?: string };
      if (data.checkout_url) {
        window.location.assign(data.checkout_url);
      }
    } catch {
      alert("Something went wrong. Please try again.");
    } finally {
      setLoading(false);
    }
  }

  const isPrimary = plan.popular;

  return (
    <div
      className="relative flex flex-col gap-5 rounded-[2px] bg-[var(--bg-2)] p-5"
      style={{
        border: isPrimary
          ? "1px solid var(--teal)"
          : "1px solid var(--border-1)",
        boxShadow: isPrimary ? "0 0 0 1px rgba(52,224,187,0.08)" : undefined,
      }}
    >
      {/* Popular badge */}
      {plan.popular && (
        <div
          className="absolute -top-3 left-1/2 -translate-x-1/2 rounded-[2px] px-3 py-0.5"
          style={{
            background: "var(--teal)",
            color: "#062018",
            fontSize: "10px",
            fontWeight: 600,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
          }}
        >
          Popular
        </div>
      )}

      {/* Header */}
      <div>
        <div className="text-[11px] font-medium uppercase tracking-widest text-[var(--text-3)]">
          {plan.name}
        </div>
        <div className="mt-2 flex items-baseline gap-1">
          <span className="font-mono tabular-nums text-[28px] font-semibold text-[var(--text-0)]">
            {plan.price}
          </span>
          <span className="text-xs text-[var(--text-3)]">{plan.period}</span>
        </div>
        <p className="mt-2 text-[13px] leading-[1.5] text-[var(--text-2)]">
          {plan.description}
        </p>
      </div>

      {/* Features */}
      <ul className="flex flex-col gap-2 border-t border-border pt-4">
        {plan.features.map((f) => (
          <li key={f} className="flex items-start gap-2">
            <CheckIcon />
            <span className="text-[13px] text-[var(--text-2)]">{f}</span>
          </li>
        ))}
      </ul>

      {/* CTA */}
      <div className="mt-auto pt-2">
        {plan.ctaHref ? (
          <a
            href={plan.ctaHref}
            className="flex w-full items-center justify-center rounded-[2px] border border-border bg-[var(--bg-3)] py-2 text-sm font-medium text-[var(--text-1)] transition-colors hover:bg-[var(--bg-4)]"
          >
            {plan.cta}
          </a>
        ) : (
          <button
            onClick={handleSubscribe}
            disabled={loading}
            className="w-full rounded-[2px] py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50"
            style={
              isPrimary
                ? {
                    background: "var(--teal)",
                    color: "#062018",
                  }
                : {
                    background: "var(--bg-3)",
                    color: "var(--text-1)",
                    border: "1px solid var(--border-1)",
                  }
            }
          >
            {loading ? "Loading…" : plan.cta}
          </button>
        )}
      </div>
    </div>
  );
}

// showAll is reserved for a future weekly-plan expansion; currently
// all three plans (Free, Pro Monthly, Pro Annual) render in every context.
// Weekly ₹399 is intentionally omitted from the self-serve UI — it is
// only surfaced inside /settings via the agent's Action component.
export function PricingCards({ showAll: _showAll = false }: { showAll?: boolean }) {
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {PLANS.map((p) => (
        <PlanCard key={p.slug} plan={p} />
      ))}
    </div>
  );
}
