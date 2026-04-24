"use client";

import { Loader2, Zap, TrendingUp, Rocket } from "lucide-react";
import Button from "@/app/dashboard/components/button";
import { FeatureRow } from "./FeatureRow";
import {
  PLAN_BY_ID,
  formatPrice,
  type PlanId,
  type Currency,
} from "@/lib/pricing";

const PLAN_ICONS: Record<PlanId, React.ElementType> = {
  launch: Zap,
  growth: TrendingUp,
  scale: Rocket,
};

interface TierCardProps {
  planId: PlanId;
  currency: Currency;
  billingCycle: "monthly" | "yearly";
  /** ID of the user's current active plan (null if none / trial expired). */
  currentPlanId: PlanId | null;
  loading: boolean;
  onCta: (planId: PlanId, isTrial: boolean) => void;
  /** True while the USD gate modal is open and we should suppress further clicks. */
  gateOpen?: boolean;
}

export function TierCard({
  planId,
  currency,
  billingCycle,
  currentPlanId,
  loading,
  onCta,
  gateOpen = false,
}: TierCardProps) {
  const tier = PLAN_BY_ID[planId];
  const Icon = PLAN_ICONS[planId];
  const isCurrent = currentPlanId === planId;

  const displayPrice = formatPrice(planId, currency, billingCycle);

  return (
    <div
      className={`relative glass rounded-2xl p-6 flex flex-col gap-5 transition-shadow ${
        tier.popular
          ? "ring-2 ring-primary shadow-lg shadow-primary/15"
          : "hover:shadow-md hover:shadow-primary/5"
      }`}
      data-testid={`tier-card-${planId}`}
    >
      {/* Popular badge */}
      {tier.popular && (
        <div className="absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap">
          <span className="px-3 py-1 text-xs font-bold rounded-full bg-primary text-primary-foreground">
            MOST POPULAR
          </span>
        </div>
      )}

      {/* Header */}
      <div className="text-center space-y-1.5">
        <div className="w-11 h-11 rounded-xl bg-primary/10 flex items-center justify-center mx-auto">
          <Icon size={22} className="text-primary" />
        </div>
        <h3 className="text-xl font-bold text-foreground">{tier.name}</h3>
        <p className="text-xs text-muted-foreground">{tier.tagline}</p>
      </div>

      {/* Price */}
      <div className="text-center space-y-0.5">
        <div className="flex items-baseline justify-center gap-1">
          <span className="text-4xl font-extrabold text-foreground tracking-tight" data-testid={`price-${planId}`}>
            {displayPrice}
          </span>
          <span className="text-sm text-muted-foreground">
            /{billingCycle === "yearly" ? "yr" : "mo"}
          </span>
        </div>
        {billingCycle === "yearly" && (
          <p className="text-xs text-muted-foreground">
            {formatPrice(planId, currency, "monthly")}/mo · 2 months free
          </p>
        )}
      </div>

      {/* Features */}
      <ul className="space-y-2.5 flex-1">
        {tier.features.map((f) => (
          <FeatureRow
            key={f}
            text={f}
            isTrial={tier.hasTrial && f.includes("trial")}
          />
        ))}
      </ul>

      {/* CTA */}
      {isCurrent ? (
        <Button variant="secondary" disabled className="w-full">
          Current plan
        </Button>
      ) : tier.hasTrial ? (
        <Button
          variant="primary"
          className="w-full"
          disabled={loading || gateOpen}
          onClick={() => onCta(planId, true)}
          data-testid={`cta-${planId}`}
        >
          {loading ? <Loader2 size={15} className="animate-spin" /> : null}
          Start 7-day trial
        </Button>
      ) : (
        <Button
          variant={tier.popular ? "primary" : "secondary"}
          className="w-full"
          disabled={loading || gateOpen}
          onClick={() => onCta(planId, false)}
          data-testid={`cta-${planId}`}
        >
          {loading ? <Loader2 size={15} className="animate-spin" /> : null}
          Subscribe
        </Button>
      )}

      {/* Money-back copy — only on Launch (the floor tier, INR ₹1,599) */}
      {tier.hasTrial && (
        <p className="text-center text-xs text-muted-foreground -mt-2">
          Money-back within your 7-day trial. No charge until day 8.
        </p>
      )}
    </div>
  );
}
