/**
 * POST /api/payments/razorpay/create-plan
 *
 * One-time admin route to create Razorpay plans for all tiers.
 * Returns plan IDs to copy into environment variables.
 * Protected: only callable with RAZORPAY_KEY_ID set (server-side).
 *
 * Body: { planId: "launch"|"growth"|"scale", billingCycle: "monthly"|"yearly" }
 * Response: { planId: "plan_xxx", ... }
 */

import { NextRequest } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createPlan } from "@/lib/razorpay";
import { VALID_PLAN_IDS, type PlanId } from "@/lib/pricing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { planId, billingCycle } = body as { planId: unknown; billingCycle: unknown };

    if (typeof planId !== "string" || !VALID_PLAN_IDS.includes(planId as PlanId)) {
      return Response.json({ error: "Invalid planId. Must be launch|growth|scale." }, { status: 400 });
    }

    if (typeof billingCycle !== "string" || !["monthly", "yearly"].includes(billingCycle)) {
      return Response.json({ error: "Invalid billingCycle. Must be monthly|yearly." }, { status: 400 });
    }

    const plan = await createPlan({
      planId: planId as PlanId,
      billingCycle: billingCycle as "monthly" | "yearly",
    });

    const envKey = billingCycle === "monthly"
      ? `RAZORPAY_PLAN_${planId.toUpperCase()}_MONTHLY`
      : `RAZORPAY_PLAN_${planId.toUpperCase()}_YEARLY`;

    return Response.json({
      plan,
      envKey,
      hint: `Set ${envKey}=${plan.id} in your .env.local`,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create plan";
    console.error("[razorpay/create-plan]", err);
    return Response.json({ error: message }, { status: 500 });
  }
}
