/**
 * POST /api/payments/razorpay/cancel
 *
 * User-initiated subscription cancellation.
 * Cancels at end of current billing period by default.
 * Pass { immediate: true } to cancel immediately.
 */

import { NextRequest } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import { cancelSubscription } from "@/lib/razorpay";
import { markCancelled } from "@/lib/subscriptions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const body = await request.json().catch(() => ({}));
    const immediate = Boolean(body?.immediate);

    const db = createServiceClient();

    // Find active/trialing subscription
    const { data: subscription } = await db
      .from("subscriptions")
      .select("id, razorpay_subscription_id, status, billing_provider")
      .eq("user_id", user.id)
      .in("status", ["active", "trialing", "pending"])
      .eq("billing_provider", "razorpay")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (!subscription) {
      return Response.json({ error: "No active Razorpay subscription found" }, { status: 404 });
    }

    const razorpaySubId = subscription.razorpay_subscription_id;

    if (!razorpaySubId) {
      return Response.json({ error: "Subscription has no Razorpay ID" }, { status: 422 });
    }

    // Cancel on Razorpay (false = at period end, true = immediately)
    await cancelSubscription(razorpaySubId, !immediate);

    // If immediate, also update local DB now (webhook will confirm)
    if (immediate) {
      await markCancelled("razorpay", razorpaySubId);
    } else {
      // Mark as cancelled-at-period-end — webhook subscription.cancelled will finalize
      await db
        .from("subscriptions")
        .update({ status: "cancelled" })
        .eq("id", subscription.id);
    }

    return Response.json({
      success: true,
      cancelledImmediately: immediate,
      subscriptionId: razorpaySubId,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to cancel subscription";
    console.error("[razorpay/cancel]", err);
    return Response.json({ error: message }, { status: 500 });
  }
}
