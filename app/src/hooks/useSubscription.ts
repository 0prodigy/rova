"use client";

import { useState, useEffect, useCallback } from "react";
import { useApi } from "./useApi";
import { PRICING_TIERS, type PlanId } from "@/lib/pricing";

// Rova tiers (post-2026-04-18 redesign). `null` = no active subscription.
export type SubscriptionTier = PlanId;

interface Subscription {
  id: string;
  tier: SubscriptionTier;
  status: string;
  billingCycle: "monthly" | "yearly";
  currentPeriodStart: string;
  currentPeriodEnd: string;
  amount: number;
  currency: string;
}

interface SubscriptionState {
  subscription: Subscription | null;
  tier: SubscriptionTier | null;
  loading: boolean;
  error: string | null;
}

const TIER_HIERARCHY: SubscriptionTier[] = ["launch", "growth", "scale"];

export function useSubscription() {
  const { apiCall, user, loading: userLoading } = useApi();
  const [state, setState] = useState<SubscriptionState>({
    subscription: null,
    tier: null,
    loading: true,
    error: null,
  });

  const fetchSubscription = useCallback(async () => {
    if (!user?.id) return;

    try {
      setState((prev) => ({ ...prev, loading: true, error: null }));
      const data = await apiCall<{
        subscription: Subscription | null;
        tier: SubscriptionTier | null;
      }>("/api/subscription");

      setState({
        subscription: data.subscription,
        tier: data.tier,
        loading: false,
        error: null,
      });
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to fetch subscription";
      setState((prev) => ({
        ...prev,
        loading: false,
        error: message,
      }));
    }
  }, [apiCall, user?.id]);

  useEffect(() => {
    if (!userLoading && user?.id) {
      fetchSubscription();
    } else if (!userLoading) {
      setState({
        subscription: null,
        tier: null,
        loading: false,
        error: null,
      });
    }
  }, [userLoading, user?.id, fetchSubscription]);

  const hasTierAccess = useCallback(
    (requiredTier: SubscriptionTier): boolean => {
      if (!state.tier) return false;
      const currentIndex = TIER_HIERARCHY.indexOf(state.tier);
      const requiredIndex = TIER_HIERARCHY.indexOf(requiredTier);
      return currentIndex >= 0 && currentIndex >= requiredIndex;
    },
    [state.tier]
  );

  const hasFeature = useCallback(
    (feature: string): boolean => {
      if (!state.tier) return false;
      return PRICING_TIERS[state.tier].features.includes(feature);
    },
    [state.tier]
  );

  const accountLimit = state.tier
    ? PRICING_TIERS[state.tier].limits.accounts
    : 0;

  const aiGenerationLimit = state.tier
    ? (PRICING_TIERS[state.tier].limits.aiPerMonth ?? -1)
    : 0;

  return {
    ...state,
    fetchSubscription,
    hasTierAccess,
    hasFeature,
    accountLimit,
    aiGenerationLimit,
  };
}
