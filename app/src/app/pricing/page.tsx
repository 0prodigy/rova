/**
 * Public pricing page (/pricing).
 *
 * Design choice: redirect authenticated users to /dashboard/pricing so they see
 * their current plan context and currency resolved from their profile.
 * Unauthenticated visitors see a lightweight static preview with geo-detected
 * currency via the x-vercel-ip-country header, then a CTA to sign up / log in.
 *
 * This keeps the canonical pricing logic in /dashboard/pricing (the full interactive
 * page) and avoids duplicating the Razorpay/Stripe integration here.
 */

import { headers } from "next/headers";
import Link from "next/link";
import { PRICING_TIERS, PLAN_ORDER, PRICING, type Currency, type PlanId } from "@/lib/pricing";
import { Check, Zap, TrendingUp, Rocket } from "lucide-react";

async function resolveCurrencyFromHeaders(): Promise<Currency> {
  const headerList = await headers();
  const country = headerList.get("x-vercel-ip-country");
  return country === "IN" ? "INR" : "USD";
}

function formatAmt(planId: PlanId, currency: Currency, cycle: "m" | "y"): string {
  const key = currency === "INR" ? "inr" : "usd";
  const amt = PRICING[planId][key][cycle];
  return currency === "INR"
    ? `₹${amt.toLocaleString("en-IN")}`
    : `$${amt}`;
}

const PLAN_ICONS: Record<PlanId, React.ElementType> = {
  launch: Zap,
  growth: TrendingUp,
  scale: Rocket,
};

export default async function PublicPricingPage() {
  const currency = await resolveCurrencyFromHeaders();

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="max-w-5xl mx-auto px-4 py-20 space-y-14">
        {/* Header */}
        <div className="text-center space-y-4">
          <h1 className="text-5xl font-extrabold tracking-tight gradient-text">
            Pricing
          </h1>
          <p className="text-muted-foreground text-lg max-w-xl mx-auto">
            Three paid plans. A 7-day trial on Launch. No free tier, no surprises.
          </p>
          <p className="text-xs text-muted-foreground">
            Prices shown in {currency === "INR" ? "Indian Rupees (₹)" : "US Dollars ($)"}
            {" "}— you can switch on the checkout page.
          </p>
        </div>

        {/* Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {PLAN_ORDER.map((planId) => {
            const tier = PRICING_TIERS[planId];
            const Icon = PLAN_ICONS[planId];
            return (
              <div
                key={planId}
                className={`relative glass rounded-2xl p-6 flex flex-col gap-5 ${
                  tier.popular ? "ring-2 ring-primary shadow-lg shadow-primary/15" : ""
                }`}
              >
                {tier.popular && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap">
                    <span className="px-3 py-1 text-xs font-bold rounded-full bg-primary text-primary-foreground">
                      MOST POPULAR
                    </span>
                  </div>
                )}

                <div className="text-center space-y-1.5">
                  <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center mx-auto">
                    <Icon size={22} className="text-primary" />
                  </div>
                  <h2 className="text-xl font-bold">{tier.name}</h2>
                  <p className="text-xs text-muted-foreground">{tier.tagline}</p>
                </div>

                <div className="text-center space-y-0.5">
                  <div className="flex items-baseline justify-center gap-1">
                    <span className="text-4xl font-extrabold tracking-tight">
                      {formatAmt(planId, currency, "m")}
                    </span>
                    <span className="text-sm text-muted-foreground">/mo</span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    or {formatAmt(planId, currency, "y")}/yr · 2 months free
                  </p>
                </div>

                <ul className="space-y-2.5 flex-1">
                  {tier.features.map((f) => (
                    <li key={f} className="flex items-start gap-2.5 text-sm">
                      <Check size={15} className="text-success shrink-0 mt-0.5" />
                      <span className="text-muted-foreground">{f}</span>
                    </li>
                  ))}
                </ul>

                <Link
                  href="/login?redirect=/dashboard/pricing"
                  className={`inline-flex items-center justify-center rounded-lg font-medium transition-colors px-4 py-2 text-sm w-full ${
                    tier.popular
                      ? "bg-primary text-primary-foreground hover:bg-accent shadow-sm shadow-primary/20"
                      : "bg-muted text-muted-foreground hover:bg-muted/80 border border-border"
                  }`}
                >
                  {tier.hasTrial ? "Start 7-day trial" : "Get started"}
                </Link>
              </div>
            );
          })}
        </div>

        {/* Trust footer */}
        <div className="text-center text-xs text-muted-foreground space-y-1">
          <p>7-day trial on Launch — no charge until day 8. Cancel before day 8 and pay nothing.</p>
          <p>Payments processed via Razorpay (INR) or Stripe (USD).</p>
        </div>
      </div>
    </main>
  );
}
