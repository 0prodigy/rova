"use client";

import { useState, useEffect, useCallback } from "react";
import {
  PRICING_TIERS,
  PLAN_ORDER,
  type Currency,
  type PricingTier,
} from "@/lib/pricing";
import { useApi } from "./useApi";

export type BillingProvider = "razorpay" | "stripe" | "unknown";

export interface GeoPricingState {
  /** ISO country code from server geo-detection (may be null before response). */
  country: string | null;
  /** Currently selected currency (can be overridden by the user). */
  currency: Currency;
  /** Which payment gateway is live for this currency. */
  provider: BillingProvider;
  /** Ordered list of tiers (same as PLAN_ORDER). */
  tiers: PricingTier[];
  /** Whether the current user is eligible for a Launch trial. */
  trialEligible: boolean;
  /** True if Stripe is env-gated (USD unavailable). */
  stripeDisabled: boolean;
  loading: boolean;
}

/**
 * Client hook for geo-aware pricing.
 * Reads resolved currency + country from GET /api/subscription (extended).
 * User can override currency via setCurrency (writes to profiles.preferred_currency).
 */
export function useGeoPricing(): GeoPricingState & {
  setCurrency: (c: Currency) => void;
} {
  const { apiCall, user } = useApi();

  const [state, setState] = useState<GeoPricingState>({
    country: null,
    currency: "INR", // safe default — majority market is India
    provider: "razorpay",
    tiers: PLAN_ORDER.map((id) => PRICING_TIERS[id]),
    trialEligible: true,
    stripeDisabled: true,
    loading: true,
  });

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const data = await apiCall<{
          geo: { country: string | null; currency: Currency; stripeEnabled: boolean };
          trialEligible: boolean;
        }>("/api/subscription?include=geo");

        if (cancelled) return;

        const currency = data.geo?.currency ?? "INR";
        const stripeEnabled = data.geo?.stripeEnabled ?? false;
        const provider: BillingProvider =
          currency === "INR" ? "razorpay" : stripeEnabled ? "stripe" : "razorpay";

        setState({
          country: data.geo?.country ?? null,
          currency,
          provider,
          tiers: PLAN_ORDER.map((id) => PRICING_TIERS[id]),
          trialEligible: data.trialEligible ?? true,
          stripeDisabled: !stripeEnabled,
          loading: false,
        });
      } catch {
        if (cancelled) return;
        // On error keep defaults; don't crash the page.
        setState((prev) => ({ ...prev, loading: false }));
      }
    }

    if (user?.id) {
      load();
    } else {
      setState((prev) => ({ ...prev, loading: false }));
    }

    return () => { cancelled = true; };
  }, [apiCall, user?.id]);

  const setCurrency = useCallback(
    async (c: Currency) => {
      setState((prev) => ({
        ...prev,
        currency: c,
        provider: c === "INR" ? "razorpay" : prev.stripeDisabled ? "razorpay" : "stripe",
      }));

      // Persist to profile (best-effort; non-blocking).
      if (user?.id) {
        try {
          await apiCall("/api/user/preferred-currency", {
            method: "PATCH",
            body: JSON.stringify({ currency: c }),
          });
        } catch {
          // Silently ignore; preference is already reflected in local state.
        }
      }
    },
    [apiCall, user?.id]
  );

  return { ...state, setCurrency };
}
