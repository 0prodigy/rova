"use client";

import { useState, useCallback } from "react";
import { useGeoPricing } from "@/hooks/useGeoPricing";
import { useSubscription } from "@/hooks/useSubscription";
import { useApi } from "@/hooks/useApi";
import { CurrencyPill } from "@/components/pricing/CurrencyPill";
import { TierCard } from "@/components/pricing/TierCard";
import { UsdGateModal } from "@/components/pricing/UsdGateModal";
import { PLAN_ORDER, type PlanId, type Currency } from "@/lib/pricing";
import { Loader2 } from "lucide-react";

export default function PricingPage() {
  const {
    currency,
    setCurrency,
    stripeDisabled,
    trialEligible,
    loading: geoLoading,
  } = useGeoPricing();

  const { tier: currentTierRaw, loading: subLoading } = useSubscription();
  // Map old tier names to new; anything not in new scheme = null
  const currentPlanId: PlanId | null =
    currentTierRaw === "launch" || currentTierRaw === "growth" || currentTierRaw === "scale"
      ? currentTierRaw
      : null;

  const [billingCycle, setBillingCycle] = useState<"monthly" | "yearly">("monthly");
  const [loadingPlan, setLoadingPlan] = useState<PlanId | null>(null);
  const [usdGateOpen, setUsdGateOpen] = useState(false);
  const [pendingPlan, setPendingPlan] = useState<{ planId: PlanId; isTrial: boolean } | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const { apiCall } = useApi();

  const loading = geoLoading || subLoading;

  /**
   * Handle the CTA click on a tier card.
   * Brief 30 exposes the actual checkout endpoints; this function calls them.
   * USD + Stripe disabled → show the gate modal instead.
   */
  const handleCta = useCallback(
    async (planId: PlanId, isTrial: boolean) => {
      setStatusMsg(null);

      // USD + Stripe disabled → show gate modal.
      if (currency === "USD" && stripeDisabled) {
        setPendingPlan({ planId, isTrial });
        setUsdGateOpen(true);
        return;
      }

      setLoadingPlan(planId);
      try {
        if (currency === "INR") {
          // Razorpay path — brief 30 creates the order.
          const orderData = await apiCall<{ orderId: string; amount: number; currency: string }>(
            "/api/payments/create-order",
            {
              method: "POST",
              body: JSON.stringify({ tier: planId, billingCycle, trial: isTrial }),
            }
          );
          // Razorpay checkout widget (script loaded by brief 30's payment flow).
          if (typeof window !== "undefined" && (window as any).Razorpay) {
            const rp = new (window as any).Razorpay({
              key: process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
              amount: orderData.amount,
              currency: orderData.currency,
              name: "Rova",
              description: `${planId} — ${billingCycle}${isTrial ? " (7-day trial)" : ""}`,
              order_id: orderData.orderId,
              handler: async (response: any) => {
                await apiCall("/api/payments/verify", {
                  method: "POST",
                  body: JSON.stringify({
                    razorpay_order_id: response.razorpay_order_id,
                    razorpay_payment_id: response.razorpay_payment_id,
                    razorpay_signature: response.razorpay_signature,
                    tier: planId,
                    billingCycle,
                  }),
                });
                setStatusMsg({ type: "success", text: `Welcome to Rova ${planId}!` });
                setLoadingPlan(null);
              },
              modal: { ondismiss: () => setLoadingPlan(null) },
              theme: { color: "#06b6d4" },
            });
            rp.open();
          } else {
            throw new Error("Payment gateway not loaded. Please refresh and try again.");
          }
        } else {
          // Stripe path (USD, enabled).
          const { url } = await apiCall<{ url: string }>(
            "/api/payments/stripe/create-session",
            {
              method: "POST",
              body: JSON.stringify({ tier: planId, billingCycle, trial: isTrial }),
            }
          );
          window.location.href = url;
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Payment failed. Please try again.";
        setStatusMsg({ type: "error", text: msg });
        setLoadingPlan(null);
      }
    },
    [currency, stripeDisabled, billingCycle, apiCall]
  );

  return (
    <div className="space-y-10 pb-16">
      {/* Header */}
      <div className="text-center space-y-3">
        <h1 className="text-4xl font-extrabold tracking-tight text-foreground">
          Simple, honest pricing
        </h1>
        <p className="text-muted-foreground text-base max-w-xl mx-auto">
          Pick a plan. Start a 7-day trial on Launch. No hidden fees.
          Cancel anytime.
        </p>
      </div>

      {/* Controls row */}
      <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
        {/* Currency pill */}
        <CurrencyPill currency={currency} onChange={setCurrency} />

        {/* Billing cycle toggle */}
        <div className="flex items-center gap-2.5">
          <span
            className={`text-sm font-medium ${
              billingCycle === "monthly" ? "text-foreground" : "text-muted-foreground"
            }`}
          >
            Monthly
          </span>
          <button
            onClick={() =>
              setBillingCycle((c) => (c === "monthly" ? "yearly" : "monthly"))
            }
            className={`relative w-14 h-7 rounded-full transition-colors cursor-pointer ${
              billingCycle === "yearly" ? "bg-primary" : "bg-muted"
            }`}
            data-testid="billing-toggle"
            aria-label="Toggle billing cycle"
          >
            <span
              className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white transition-transform ${
                billingCycle === "yearly" ? "translate-x-7" : "translate-x-0"
              }`}
            />
          </button>
          <span
            className={`text-sm font-medium ${
              billingCycle === "yearly" ? "text-foreground" : "text-muted-foreground"
            }`}
          >
            Yearly
          </span>
          {billingCycle === "yearly" && (
            <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-success/20 text-success">
              2 months free
            </span>
          )}
        </div>
      </div>

      {/* Status message */}
      {statusMsg && (
        <div
          className={`max-w-md mx-auto p-3 rounded-lg text-sm text-center ${
            statusMsg.type === "success"
              ? "bg-success/10 border border-success/20 text-success"
              : "bg-danger/10 border border-danger/20 text-danger"
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Tier cards */}
      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 size={28} className="animate-spin text-muted-foreground" />
        </div>
      ) : (
        <div
          className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto"
          data-testid="tier-cards-grid"
        >
          {PLAN_ORDER.map((planId) => (
            <TierCard
              key={planId}
              planId={planId}
              currency={currency}
              billingCycle={billingCycle}
              currentPlanId={currentPlanId}
              loading={loadingPlan === planId}
              onCta={handleCta}
              gateOpen={usdGateOpen}
            />
          ))}
        </div>
      )}

      {/* Footer trust signals */}
      <div className="max-w-2xl mx-auto text-center space-y-1.5 text-xs text-muted-foreground">
        <p>
          7-day trial on Launch — card on file, no charge until day 8. Cancel
          any time before day 8 and you pay nothing.
        </p>
        <p>
          {currency === "INR"
            ? "INR payments processed securely via Razorpay."
            : stripeDisabled
            ? "USD checkout via Stripe is rolling out — switch to INR now or join the waitlist."
            : "USD payments processed securely via Stripe."}
        </p>
      </div>

      {/* USD gate modal */}
      {usdGateOpen && (
        <UsdGateModal
          onClose={() => {
            setUsdGateOpen(false);
            setPendingPlan(null);
          }}
          onSwitchToINR={() => {
            setCurrency("INR");
            // Re-trigger the CTA that was blocked, now in INR.
            if (pendingPlan) {
              setTimeout(() => handleCta(pendingPlan.planId, pendingPlan.isTrial), 50);
            }
          }}
        />
      )}
    </div>
  );
}
