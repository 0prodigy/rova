// POST /api/razorpay/checkout — start a checkout flow.
//
// Phase 2 Slice 2g-billing / commit 3. Plumbs the settings page's
// plan-selection Action buttons to Razorpay. Two flows depending on
// plan kind:
//
//   - pro_monthly | pro_annual  →  subscriptions.create(plan_id),
//                                   UPSERT subscriptions row,
//                                   return subscription.short_url.
//   - weekly                    →  orders.create(amount_inr * 100),
//                                   no subscriptions row (one-off),
//                                   return a checkout URL.
//   - free | enterprise | other →  400.
//
// Razorpay's hosted checkout for Orders does NOT come back as a
// `short_url` from `orders.create`; the canonical browser pattern is
// the Razorpay Standard Checkout modal opened via the JS SDK with
// `{order_id, key_id}`. We don't ship that modal in commit 3 — for
// weekly we return the dashboard order URL pattern as a usable stub.
// This is a known gap, surfaced explicitly. A follow-up will swap to
// the modal launcher.
//
// Auth: SSR cookies. The subscriptions UPSERT goes through the
// service-role client because the table has no INSERT/UPDATE policy
// for `authenticated` (writes happen from the webhook + this route,
// both server-side).

import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { createServiceClient } from "@/lib/supabase";
import { getRazorpayClient, pickPlanRazorpayId } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type PlanRow = {
  id: string;
  slug: string;
  amount_inr: number | null;
  amount_usd: number | null;
  razorpay_plan_id_test: string | null;
  razorpay_plan_id_live: string | null;
  feature_flags: Record<string, unknown> | null;
};

const SUBSCRIPTION_SLUGS = new Set(["pro_monthly", "pro_annual"]);
const ORDER_SLUGS = new Set(["weekly"]);
const REJECT_SLUGS = new Set(["free", "enterprise"]);

export async function POST(req: NextRequest) {
  // 1. Auth.
  const cookieStore = await cookies();
  const ssr = createClient(cookieStore);
  const {
    data: { user },
  } = await ssr.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  // 2. Body.
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const plan_slug = typeof body.plan_slug === "string" ? body.plan_slug : "";
  if (!plan_slug) {
    return NextResponse.json(
      { error: "missing plan_slug" },
      { status: 400 },
    );
  }
  if (REJECT_SLUGS.has(plan_slug)) {
    return NextResponse.json(
      { error: `plan '${plan_slug}' has no self-serve checkout` },
      { status: 400 },
    );
  }

  // 3. Look up plan row.
  const svc = createServiceClient();
  const planRes = await svc
    .from("plans")
    .select(
      "id, slug, amount_inr, amount_usd, razorpay_plan_id_test, razorpay_plan_id_live, feature_flags",
    )
    .eq("slug", plan_slug)
    .maybeSingle<PlanRow>();
  if (planRes.error) {
    console.error("[api/razorpay/checkout] plans lookup:", planRes.error);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }
  if (!planRes.data) {
    return NextResponse.json(
      { error: `unknown plan '${plan_slug}'` },
      { status: 400 },
    );
  }
  const plan = planRes.data;

  // 4. Dispatch.
  if (SUBSCRIPTION_SLUGS.has(plan_slug)) {
    return handleSubscription(svc, plan, user.id);
  }
  if (ORDER_SLUGS.has(plan_slug)) {
    return handleOrder(plan);
  }
  return NextResponse.json(
    { error: `unsupported plan '${plan_slug}'` },
    { status: 400 },
  );
}

async function handleSubscription(
  svc: ReturnType<typeof createServiceClient>,
  plan: PlanRow,
  userId: string,
): Promise<NextResponse> {
  let razorpayPlanId: string;
  try {
    razorpayPlanId = pickPlanRazorpayId(plan);
  } catch (exc) {
    console.error("[api/razorpay/checkout] pickPlanRazorpayId:", exc);
    return NextResponse.json(
      { error: (exc as Error).message },
      { status: 500 },
    );
  }

  // total_count = 12 → 12 cycles. For pro_annual that's a 12-year
  // subscription; for pro_monthly it's a year. Razorpay re-bills until
  // the cap is hit or the subscription is cancelled.
  let subscription: { id: string; short_url?: string; status?: string };
  try {
    const client = getRazorpayClient();
    subscription = (await client.subscriptions.create({
      plan_id: razorpayPlanId,
      total_count: 12,
      customer_notify: 1,
    })) as typeof subscription;
  } catch (exc) {
    console.error("[api/razorpay/checkout] subscriptions.create:", exc);
    return NextResponse.json(
      {
        error: "razorpay subscription create failed",
        detail: (exc as Error).message,
      },
      { status: 502 },
    );
  }

  // UPSERT subscriptions row keyed by user_id (UNIQUE per migration 005
  // line 149). We seed status='authenticated'; the
  // `subscription.activated` webhook flips it to 'active' once Razorpay
  // confirms the first charge.
  const upsertRes = await svc
    .from("subscriptions")
    .upsert(
      {
        user_id: userId,
        razorpay_subscription_id: subscription.id,
        plan_id: plan.id,
        status: "authenticated",
      },
      { onConflict: "user_id" },
    )
    .select("id");
  if (upsertRes.error) {
    console.error("[api/razorpay/checkout] subscriptions upsert:", upsertRes.error);
    // Don't leave the user with a Razorpay sub that we can't reconcile;
    // surface the error rather than returning the checkout URL.
    return NextResponse.json(
      { error: "subscriptions upsert failed", detail: upsertRes.error.message },
      { status: 500 },
    );
  }

  return NextResponse.json({
    checkout_url: subscription.short_url ?? "",
    subscription_id: subscription.id,
  });
}

async function handleOrder(plan: PlanRow): Promise<NextResponse> {
  if (typeof plan.amount_inr !== "number" || plan.amount_inr <= 0) {
    return NextResponse.json(
      { error: `plan '${plan.slug}' has no INR amount` },
      { status: 400 },
    );
  }

  let order: { id: string; short_url?: string };
  try {
    const client = getRazorpayClient();
    order = (await client.orders.create({
      amount: plan.amount_inr * 100, // paise
      currency: "INR",
      notes: { plan_slug: plan.slug },
    })) as typeof order;
  } catch (exc) {
    console.error("[api/razorpay/checkout] orders.create:", exc);
    return NextResponse.json(
      {
        error: "razorpay order create failed",
        detail: (exc as Error).message,
      },
      { status: 502 },
    );
  }

  // Orders don't carry a hosted-checkout URL the way Subscriptions do.
  // Return short_url if Razorpay populated one; otherwise the dashboard
  // order page as a stub. Browser-side will swap to the modal launcher
  // in a follow-up commit.
  const checkout_url =
    order.short_url ??
    `https://dashboard.razorpay.com/app/orders/${order.id}`;

  return NextResponse.json({
    checkout_url,
    order_id: order.id,
    stub_reason: order.short_url
      ? undefined
      : "razorpay orders.create did not return short_url; using dashboard URL stub. Follow-up will mount the JS modal.",
  });
}
