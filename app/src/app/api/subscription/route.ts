import { NextRequest } from "next/server";
import { createServiceClient } from "@/lib/supabase";
import { getAuthUser, unauthorizedResponse } from "@/lib/auth";
import { type Currency } from "@/lib/pricing";

// Stripe is env-gated: only enabled when STRIPE_SECRET_KEY is present.
function isStripeEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export async function GET(request: NextRequest) {
  const user = await getAuthUser(request);
  if (!user) return unauthorizedResponse();

  try {
    const supabase = createServiceClient();
    const includeGeo = request.nextUrl.searchParams.get("include") === "geo";

    // ── Subscription lookup ────────────────────────────────────────────────
    const { data, error } = await supabase
      .from("subscriptions")
      .select("*")
      .eq("user_id", user.id)
      .in("status", ["active", "trialing"])
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (error) throw error;

    // ── Trial eligibility ──────────────────────────────────────────────────
    // User is trial-eligible if they have never had an active subscription.
    const { count: subCount } = await supabase
      .from("subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id);

    const trialEligible = subCount === 0;

    // ── Expiry check ───────────────────────────────────────────────────────
    if (data && data.current_period_end && new Date(data.current_period_end) < new Date()) {
      await supabase
        .from("subscriptions")
        .update({ status: "expired" })
        .eq("id", data.id);

      await supabase
        .from("profiles")
        .update({ subscription_tier: "launch" })
        .eq("id", user.id);

      // Treat as no active subscription.
      const geoPayload = includeGeo ? buildGeoPayload(request) : undefined;
      return Response.json({
        subscription: null,
        tier: null,
        trialEligible,
        ...(geoPayload ? { geo: geoPayload } : {}),
      });
    }

    // ── Geo payload (optional) ─────────────────────────────────────────────
    const geoPayload = includeGeo ? buildGeoPayload(request) : undefined;

    if (!data) {
      return Response.json({
        subscription: null,
        tier: null,
        trialEligible,
        ...(geoPayload ? { geo: geoPayload } : {}),
      });
    }

    return Response.json({
      subscription: {
        id: data.id,
        tier: data.tier,
        status: data.status,
        billingCycle: data.billing_cycle,
        currentPeriodStart: data.current_period_start,
        currentPeriodEnd: data.current_period_end,
        amount: data.amount,
        currency: data.currency,
      },
      tier: data.tier,
      trialEligible,
      ...(geoPayload ? { geo: geoPayload } : {}),
    });
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to fetch subscription";
    return Response.json({ error: message }, { status: 500 });
  }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function buildGeoPayload(request: NextRequest) {
  const country = request.headers.get("x-vercel-ip-country") ?? null;
  const currency: Currency = country === "IN" ? "INR" : "USD";
  const stripeEnabled = isStripeEnabled();
  return { country, currency, stripeEnabled };
}
