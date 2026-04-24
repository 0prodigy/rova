/**
 * POST /api/payments/stripe/portal
 *
 * Creates a Stripe Billing Portal session for the authenticated user.
 * Env-gated: returns 503 if Stripe is disabled.
 */

import { NextRequest } from "next/server";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { createServiceClient } from "@/lib/supabase";
import {
  isStripeEnabled,
  getStripe,
  createBillingPortalSession,
  STRIPE_DISABLED_RESPONSE,
} from "@/lib/stripe";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  if (!isStripeEnabled()) {
    return Response.json(STRIPE_DISABLED_RESPONSE, { status: 503 });
  }

  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  const db = createServiceClient();

  // Find the user's Stripe customer ID
  const { data } = await db
    .from("subscriptions")
    .select("stripe_customer_id")
    .eq("user_id", user.id)
    .eq("billing_provider", "stripe")
    .not("stripe_customer_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!data?.stripe_customer_id) {
    return Response.json(
      { error: "No Stripe customer found. Subscribe first." },
      { status: 404 }
    );
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const returnUrl = `${appUrl}/dashboard/pricing`;

  const stripe = (await getStripe())!;
  const portalSession = await createBillingPortalSession(
    stripe,
    data.stripe_customer_id,
    returnUrl
  );

  return Response.json({ url: portalSession.url });
}
