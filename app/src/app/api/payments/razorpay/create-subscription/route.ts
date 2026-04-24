/**
 * POST /api/payments/razorpay/create-subscription
 *
 * Creates a Razorpay subscription for the given tier + cycle.
 * For Launch with trial=true: sets start_at 7 days ahead + ₹1 mandate auth.
 * Returns the Razorpay subscription object for the client to open checkout.
 *
 * Guards:
 * - Auth required.
 * - Only valid plan IDs accepted (launch/growth/scale); legacy names → 400.
 * - No duplicate active/trialing subscription.
 * - Trial only available for Launch tier + trial-eligible users.
 */

import { NextRequest } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { createSubscriptionWithTrial } from "@/lib/razorpay";
import { VALID_PLAN_IDS, type PlanId } from "@/lib/pricing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { tier, billingCycle, trial } = body as {
      tier: unknown;
      billingCycle: unknown;
      trial?: boolean;
    };

    // ── Validate tier ──────────────────────────────────────────────────────────
    if (typeof tier !== "string" || !VALID_PLAN_IDS.includes(tier as PlanId)) {
      return Response.json(
        {
          error: "Invalid tier. Must be one of: launch, growth, scale.",
          hint: "Old tier names (starter/pro/business/free) are no longer accepted.",
        },
        { status: 400 }
      );
    }

    if (
      typeof billingCycle !== "string" ||
      !["monthly", "yearly"].includes(billingCycle)
    ) {
      return Response.json(
        { error: "Invalid billingCycle. Must be 'monthly' or 'yearly'." },
        { status: 400 }
      );
    }

    const planId = tier as PlanId;
    const cycle = billingCycle as "monthly" | "yearly";
    const withTrial = Boolean(trial) && planId === "launch";

    const db = createServiceClient();

    // ── Guard: no duplicate active subscription ────────────────────────────────
    const { data: existing } = await db
      .from("subscriptions")
      .select("id, status")
      .eq("user_id", user.id)
      .in("status", ["active", "trialing", "pending"])
      .maybeSingle();

    if (existing) {
      return Response.json(
        {
          error: "Active subscription already exists.",
          subscriptionId: existing.id,
          status: existing.status,
        },
        { status: 409 }
      );
    }

    // ── Guard: trial eligibility ───────────────────────────────────────────────
    if (withTrial) {
      const { data: profile } = await db
        .from("profiles")
        .select("trial_eligible")
        .eq("id", user.id)
        .single();

      if (!profile?.trial_eligible) {
        return Response.json(
          { error: "Trial not available. You have already used your 7-day trial." },
          { status: 422 }
        );
      }
    }

    // ── Create Razorpay subscription ───────────────────────────────────────────
    const { subscription, trialEndsAt } = await createSubscriptionWithTrial({
      userId: user.id,
      planId,
      billingCycle: cycle,
      withTrial,
      email: user.email,
    });

    // ── Insert pending subscription row (confirmed by webhook) ─────────────────
    await db.from("subscriptions").insert({
      user_id: user.id,
      tier: planId,
      billing_provider: "razorpay",
      razorpay_subscription_id: subscription.id,
      status: withTrial ? "trialing" : "pending",
      billing_cycle: cycle,
      currency: "INR",
      amount: 0, // will be updated by webhook on charge
      trial_eligible: withTrial,
      trial_ends_at: trialEndsAt?.toISOString() ?? null,
      current_period_start: new Date().toISOString(),
      current_period_end: (trialEndsAt ?? new Date()).toISOString(),
      billing_region: "IN",
    });

    return Response.json({
      subscriptionId: subscription.id,
      razorpayKeyId: process.env.RAZORPAY_KEY_ID,
      planId,
      billingCycle: cycle,
      withTrial,
      trialEndsAt: trialEndsAt?.toISOString() ?? null,
      status: subscription.status,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create subscription";
    console.error("[razorpay/create-subscription]", err);
    return Response.json({ error: message }, { status: 500 });
  }
}
