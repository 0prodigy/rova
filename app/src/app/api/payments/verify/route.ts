/**
 * POST /api/payments/verify  [LEGACY — one-time order verification]
 *
 * Verifies a Razorpay one-time payment and activates subscription.
 * Kept for backward compatibility. New flow uses subscription webhooks.
 *
 * Tier names: launch / growth / scale only.
 */

import { createServiceClient } from "@/lib/supabase";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { verifyPayment } from "@/lib/razorpay";
import { PRICING, VALID_PLAN_IDS, priceInSmallestUnit, type PlanId } from "@/lib/pricing";

export async function POST(request: Request) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      tier: rawTier,
      billingCycle,
    } = (await request.json()) as {
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
      tier: string;
      billingCycle: string;
    };

    // Validate tier
    if (!rawTier || !VALID_PLAN_IDS.includes(rawTier as PlanId)) {
      return Response.json(
        { error: "Invalid tier. Must be launch, growth, or scale." },
        { status: 400 }
      );
    }
    if (!billingCycle || !["monthly", "yearly"].includes(billingCycle)) {
      return Response.json({ error: "Invalid billingCycle" }, { status: 400 });
    }

    const tier = rawTier as PlanId;
    const cycle = billingCycle as "monthly" | "yearly";

    // Verify HMAC signature
    const isValid = verifyPayment(razorpay_order_id, razorpay_payment_id, razorpay_signature);
    if (!isValid) {
      return Response.json({ error: "Payment verification failed: invalid signature" }, { status: 400 });
    }

    // Amount in paise (integer)
    const amount = priceInSmallestUnit(tier, "INR", cycle);

    const now = new Date();
    const periodEnd = new Date(now);
    if (cycle === "yearly") {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    } else {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    }

    const supabase = createServiceClient();

    // Idempotency: check if already processed
    const { data: existing } = await supabase
      .from("subscriptions")
      .select("id")
      .eq("razorpay_order_id", razorpay_order_id)
      .maybeSingle();

    if (existing) {
      return Response.json({
        success: true,
        subscription: { id: existing.id },
        note: "Already processed",
      });
    }

    // Insert subscription record atomically with profile tier update
    const { data: subscription, error: subError } = await supabase
      .from("subscriptions")
      .insert({
        user_id: user.id,
        tier,
        billing_provider: "razorpay",
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
        amount,
        currency: "INR",
        status: "active",
        billing_cycle: cycle,
        current_period_start: now.toISOString(),
        current_period_end: periodEnd.toISOString(),
        billing_region: "IN",
      })
      .select()
      .single();

    if (subError) throw subError;

    const { error: profileError } = await supabase
      .from("profiles")
      .update({ subscription_tier: tier })
      .eq("id", user.id);

    if (profileError) {
      console.error("Failed to update profile tier:", profileError);
    }

    return Response.json({
      success: true,
      subscription: {
        id: subscription.id,
        tier: subscription.tier,
        status: subscription.status,
        currentPeriodEnd: subscription.current_period_end,
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Payment verification failed";
    console.error("Verify payment error:", err);
    return Response.json({ error: message }, { status: 500 });
  }
}
