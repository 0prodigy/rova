/**
 * POST /api/payments/trial/create
 *
 * Start a 7-day Launch trial for a new user (card-on-file via Razorpay).
 * Delegates to /api/payments/razorpay/create-subscription with trial=true.
 *
 * This is the primary trial entry-point called from the pricing page CTA.
 */

import { NextRequest } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { createSubscriptionWithTrial } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  const db = createServiceClient();

  // Guard: already has a subscription
  const { data: existing } = await db
    .from("subscriptions")
    .select("id, status")
    .eq("user_id", user.id)
    .in("status", ["active", "trialing", "pending"])
    .maybeSingle();

  if (existing) {
    return Response.json(
      { error: "Subscription already exists", existing },
      { status: 409 }
    );
  }

  // Guard: trial eligibility
  const { data: profile } = await db
    .from("profiles")
    .select("trial_eligible")
    .eq("id", user.id)
    .single();

  if (!profile?.trial_eligible) {
    return Response.json(
      { error: "Trial already used. Start a paid subscription instead." },
      { status: 422 }
    );
  }

  try {
    const { subscription, trialEndsAt } = await createSubscriptionWithTrial({
      userId: user.id,
      planId: "launch",
      billingCycle: "monthly",
      withTrial: true,
      email: user.email,
    });

    // Insert pending/trialing row — webhook will confirm status
    await db.from("subscriptions").insert({
      user_id: user.id,
      tier: "launch",
      billing_provider: "razorpay",
      razorpay_subscription_id: subscription.id,
      status: "trialing",
      billing_cycle: "monthly",
      currency: "INR",
      amount: 0,
      trial_eligible: true,
      trial_ends_at: trialEndsAt?.toISOString() ?? null,
      current_period_start: new Date().toISOString(),
      current_period_end: (trialEndsAt ?? new Date()).toISOString(),
      billing_region: "IN",
    });

    // Update profile trial_eligible → false (used)
    await db
      .from("profiles")
      .update({ trial_eligible: false, subscription_tier: "launch" })
      .eq("id", user.id);

    return Response.json({
      success: true,
      subscriptionId: subscription.id,
      razorpayKeyId: process.env.RAZORPAY_KEY_ID,
      trialEndsAt: trialEndsAt?.toISOString() ?? null,
      status: "trialing",
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to start trial";
    console.error("[trial/create]", err);
    return Response.json({ error: message }, { status: 500 });
  }
}
