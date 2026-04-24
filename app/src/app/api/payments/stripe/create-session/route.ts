/**
 * POST /api/payments/stripe/create-session
 *
 * Creates a Stripe Checkout Session for subscription.
 * Env-gated: returns 503 if STRIPE_SECRET_KEY is not set.
 *
 * Body: { tier, billingCycle, trial? }
 * Response: { sessionId, url } or 503 { error: "stripe_disabled", ... }
 */

import { NextRequest } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import {
  isStripeEnabled,
  getStripe,
  createCheckoutSession,
  STRIPE_DISABLED_RESPONSE,
} from "@/lib/stripe";
import { VALID_PLAN_IDS, type PlanId } from "@/lib/pricing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  // ── Env gate ──────────────────────────────────────────────────────────────
  if (!isStripeEnabled()) {
    return Response.json(STRIPE_DISABLED_RESPONSE, { status: 503 });
  }

  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const body = await request.json();
    const { tier, billingCycle, trial } = body as {
      tier: unknown;
      billingCycle: unknown;
      trial?: boolean;
    };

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

    // ── Guard: existing active subscription ──────────────────────────────────
    const db = createServiceClient();
    const { data: existing } = await db
      .from("subscriptions")
      .select("id, status")
      .eq("user_id", user.id)
      .in("status", ["active", "trialing", "pending"])
      .maybeSingle();

    if (existing) {
      return Response.json(
        { error: "Active subscription already exists", existing },
        { status: 409 }
      );
    }

    // ── Trial eligibility check ───────────────────────────────────────────────
    if (withTrial) {
      const { data: profile } = await db
        .from("profiles")
        .select("trial_eligible")
        .eq("id", user.id)
        .single();

      if (!profile?.trial_eligible) {
        return Response.json(
          { error: "Trial already used. Subscribe directly." },
          { status: 422 }
        );
      }
    }

    // ── Resolve existing Stripe customer ID ───────────────────────────────────
    const { data: existingSub } = await db
      .from("subscriptions")
      .select("stripe_customer_id")
      .eq("user_id", user.id)
      .eq("billing_provider", "stripe")
      .not("stripe_customer_id", "is", null)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const stripe = (await getStripe())!;
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";

    const session = await createCheckoutSession({
      stripe,
      userId: user.id,
      email: user.email,
      planId,
      billingCycle: cycle,
      withTrial,
      existingCustomerId: existingSub?.stripe_customer_id ?? null,
      successUrl: `${appUrl}/dashboard/pricing?stripe_session_id={CHECKOUT_SESSION_ID}`,
      cancelUrl: `${appUrl}/dashboard/pricing?cancelled=1`,
    });

    return Response.json({
      sessionId: session.id,
      url: session.url,
      planId,
      billingCycle: cycle,
      withTrial,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Failed to create Stripe session";
    console.error("[stripe/create-session]", err);
    return Response.json({ error: message }, { status: 500 });
  }
}
