/**
 * POST /api/payments/stripe/webhook
 *
 * Stripe webhook handler — env-gated.
 * Next.js 16 raw-body pattern: export runtime='nodejs' + await req.text().
 *
 * Events handled:
 *   checkout.session.completed         — checkout done; subscription created
 *   customer.subscription.updated      — plan change, trial → active, etc.
 *   customer.subscription.deleted      — cancellation confirmed
 *   invoice.payment_failed             — payment failed
 *
 * Idempotency: event.id deduped via processed_webhook_events.
 * Signature verified BEFORE any DB write.
 */

import crypto from "crypto";
import { isStripeEnabled, getStripe, constructStripeEvent, STRIPE_DISABLED_RESPONSE } from "@/lib/stripe";
import {
  isEventAlreadyProcessed,
  markEventProcessed,
  upsertSubscriptionFromStripe,
  markCancelled,
} from "@/lib/subscriptions";
import { type PlanId, VALID_PLAN_IDS } from "@/lib/pricing";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isStripeEnabled()) {
    return Response.json(STRIPE_DISABLED_RESPONSE, { status: 503 });
  }

  // ── 1. Read raw body ───────────────────────────────────────────────────────
  const rawBody = await request.text();
  const signature = request.headers.get("stripe-signature") ?? "";

  if (!signature) {
    return Response.json({ error: "Missing stripe-signature header" }, { status: 400 });
  }

  // ── 2. Verify signature BEFORE any DB write ────────────────────────────────
  const stripe = (await getStripe())!;
  let event: Awaited<ReturnType<typeof stripe.events.retrieve>>;
  try {
    event = constructStripeEvent(stripe, rawBody, signature) as any;
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Signature verification failed";
    console.error("[stripe/webhook] signature error:", msg);
    return Response.json({ error: msg }, { status: 400 });
  }

  // ── 3. Idempotency check ──────────────────────────────────────────────────
  const alreadyProcessed = await isEventAlreadyProcessed("stripe", event.id);
  if (alreadyProcessed) {
    return Response.json({ received: true, skipped: true });
  }

  // ── 4. Process event ──────────────────────────────────────────────────────
  const payloadHash = crypto.createHash("sha256").update(rawBody).digest("hex");

  try {
    switch (event.type) {
      case "checkout.session.completed": {
        await handleCheckoutCompleted(stripe, event.data.object as any);
        break;
      }
      case "customer.subscription.updated": {
        await handleSubscriptionUpdated(stripe, event.data.object as any);
        break;
      }
      case "customer.subscription.deleted": {
        await handleSubscriptionDeleted(event.data.object as any);
        break;
      }
      case "invoice.payment_failed": {
        await handleInvoicePaymentFailed(event.data.object as any);
        break;
      }
      default:
        // Acknowledge unhandled events without error
        break;
    }

    await markEventProcessed("stripe", event.id, event.type, payloadHash);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Webhook processing failed";
    console.error(`[stripe/webhook] ${event.type} error:`, err);
    return Response.json({ error: msg }, { status: 500 });
  }

  return Response.json({ received: true });
}

// ─── Event handlers ────────────────────────────────────────────────────────────

async function handleCheckoutCompleted(stripe: any, session: any) {
  const userId: string = session.metadata?.user_id ?? "";
  const planId: PlanId = session.metadata?.plan_id as PlanId;
  const billingCycle: "monthly" | "yearly" =
    session.metadata?.billing_cycle === "yearly" ? "yearly" : "monthly";

  if (!userId || !VALID_PLAN_IDS.includes(planId)) {
    console.warn("[stripe/webhook] checkout.session.completed: missing userId or invalid planId", { userId, planId });
    return;
  }

  const stripeSubId: string = session.subscription ?? "";
  const customerId: string =
    typeof session.customer === "string" ? session.customer : session.customer?.id ?? "";

  if (!stripeSubId) return;

  // Fetch full subscription to get period dates
  const sub = await stripe.subscriptions.retrieve(stripeSubId);
  const periodStart = new Date(sub.current_period_start * 1000);
  const periodEnd = new Date(sub.current_period_end * 1000);

  // Amount in cents from the first line item
  const amountCents: number = sub.items?.data?.[0]?.price?.unit_amount ?? 0;

  const status = sub.status === "trialing" ? "trialing" : "active";

  await upsertSubscriptionFromStripe({
    userId,
    stripeSubscriptionId: stripeSubId,
    stripeCustomerId: customerId,
    planId,
    billingCycle,
    status,
    amountCents,
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
  });
}

async function handleSubscriptionUpdated(stripe: any, sub: any) {
  const userId: string = sub.metadata?.user_id ?? "";
  const planId: PlanId = sub.metadata?.plan_id as PlanId;
  const billingCycle: "monthly" | "yearly" =
    sub.metadata?.billing_cycle === "yearly" ? "yearly" : "monthly";

  if (!userId || !VALID_PLAN_IDS.includes(planId)) return;

  const status =
    sub.status === "trialing"
      ? "trialing"
      : sub.status === "active"
      ? "active"
      : sub.status === "past_due" || sub.status === "unpaid"
      ? "pending"
      : sub.status === "canceled"
      ? "cancelled"
      : "expired";

  const amountCents: number = sub.items?.data?.[0]?.price?.unit_amount ?? 0;
  const customerId: string =
    typeof sub.customer === "string" ? sub.customer : sub.customer?.id ?? "";

  await upsertSubscriptionFromStripe({
    userId,
    stripeSubscriptionId: sub.id,
    stripeCustomerId: customerId,
    planId,
    billingCycle,
    status,
    amountCents,
    currentPeriodStart: new Date(sub.current_period_start * 1000),
    currentPeriodEnd: new Date(sub.current_period_end * 1000),
  });
}

async function handleSubscriptionDeleted(sub: any) {
  const stripeSubId: string = sub.id ?? "";
  if (stripeSubId) {
    await markCancelled("stripe", stripeSubId);
  }
}

async function handleInvoicePaymentFailed(invoice: any) {
  const stripeSubId: string =
    typeof invoice.subscription === "string"
      ? invoice.subscription
      : invoice.subscription?.id ?? "";

  if (!stripeSubId) return;

  // We don't cancel yet — Stripe will retry and eventually fire subscription.deleted
  // Just update status to pending
  const { createServiceClient } = await import("@/lib/supabase");
  const db = createServiceClient();
  await db
    .from("subscriptions")
    .update({ status: "pending" })
    .eq("stripe_subscription_id", stripeSubId);
}
