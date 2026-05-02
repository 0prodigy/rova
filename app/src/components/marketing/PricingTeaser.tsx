// PricingTeaser — landing-page pricing section with plan cards. RSC host.
import * as React from "react";
import Link from "next/link";
import { PricingCards } from "./PricingCards";

export function PricingTeaser() {
  return (
    <section
      className="border-t border-border"
      style={{ background: "var(--bg-0)" }}
    >
      <div className="mx-auto max-w-[1280px] px-6 py-20">
        <div className="mb-10 flex items-end justify-between gap-4">
          <div>
            <span className="text-xs font-medium uppercase tracking-widest text-[var(--text-3)]">
              Pricing
            </span>
            <h2 className="mt-2 text-[22px] font-semibold leading-snug text-[var(--text-0)]">
              Simple, transparent plans.
            </h2>
          </div>
          <Link
            href="/pricing"
            className="shrink-0 text-[13px] text-[var(--teal)] hover:underline"
          >
            Full comparison &rarr;
          </Link>
        </div>

        <PricingCards />
      </div>
    </section>
  );
}
