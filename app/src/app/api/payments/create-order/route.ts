/**
 * POST /api/payments/create-order  [LEGACY — one-time order flow]
 *
 * Creates a one-time Razorpay order for the given tier + billingCycle.
 * New code should use POST /api/payments/razorpay/create-subscription instead
 * (which handles subscriptions + trials). This route is kept for backward
 * compatibility only.
 *
 * Tier names: launch / growth / scale (old: starter/pro/business → rejected 400).
 */

import { createServiceClient } from "@/lib/supabase";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createOrder } from "@/lib/razorpay";
import { PRICING, VALID_PLAN_IDS, priceInSmallestUnit, type PlanId } from "@/lib/pricing";

// Legacy tier name remapping (old → new)
const TIER_ALIAS: Record<string, PlanId> = {
  starter: "launch",
  pro: "growth",
  business: "scale",
};

export async function POST(request: Request) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const { tier: rawTier, billingCycle } = (await request.json()) as {
      tier: string;
      billingCycle: string;
    };

    // Reject old names with hint
    if (rawTier === "free") {
      return Response.json(
        { error: "Free tier no longer exists. Use trial instead: POST /api/payments/trial/create" },
        { status: 400 }
      );
    }

    if (TIER_ALIAS[rawTier]) {
      return Response.json(
        {
          error: `Tier name '${rawTier}' is deprecated. Use '${TIER_ALIAS[rawTier]}' instead.`,
          newTier: TIER_ALIAS[rawTier],
        },
        { status: 400 }
      );
    }

    if (!rawTier || !VALID_PLAN_IDS.includes(rawTier as PlanId)) {
      return Response.json(
        { error: "Invalid tier. Valid options: launch, growth, scale." },
        { status: 400 }
      );
    }

    if (!billingCycle || !["monthly", "yearly"].includes(billingCycle)) {
      return Response.json({ error: "Invalid billingCycle. Must be monthly or yearly." }, { status: 400 });
    }

    const tier = rawTier as PlanId;
    const cycle = billingCycle as "monthly" | "yearly";

    // Amount in paise (integer, never float)
    const amount = priceInSmallestUnit(tier, "INR", cycle);

    const receipt = `rova_${user.id.slice(0, 8)}_${tier}_${cycle}_${new Date().toISOString().slice(0, 7).replace("-", "")}`;

    const order = await createOrder(amount, "INR", receipt, {
      user_id: user.id,
      tier,
      billing_cycle: cycle,
      user_email: user.email ?? "",
    });

    return Response.json({
      orderId: order.id,
      amount: order.amount,
      currency: order.currency,
      tier,
      billingCycle: cycle,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create order";
    console.error("Create order error:", err);
    return Response.json({ error: message }, { status: 500 });
  }
}
