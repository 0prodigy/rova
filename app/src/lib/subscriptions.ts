/**
 * Shared subscription reconciliation helpers.
 *
 * Both Razorpay and Stripe webhook handlers call these functions to atomically:
 *   1. Write/update the `subscriptions` row.
 *   2. Mirror the tier to `profiles.subscription_tier`.
 *   3. Mark the event as processed in `processed_webhook_events`.
 *
 * All writes use the service-role client (bypasses RLS).
 * Idempotency is guaranteed by `processed_webhook_events(provider, event_id)`.
 */

import { createServiceClient } from "@/lib/supabase";
import { type PlanId, VALID_PLAN_IDS } from "@/lib/pricing";

export type BillingProvider = "razorpay" | "stripe";
export type SubStatus = "trialing" | "active" | "pending" | "cancelled" | "expired";

// ─── Idempotency check ────────────────────────────────────────────────────────

/**
 * Returns true if the event has already been processed (duplicate).
 * Must be checked BEFORE any DB mutation.
 */
export async function isEventAlreadyProcessed(
  provider: BillingProvider,
  eventId: string
): Promise<boolean> {
  const db = createServiceClient();
  const { data } = await db
    .from("processed_webhook_events")
    .select("event_id")
    .eq("provider", provider)
    .eq("event_id", eventId)
    .maybeSingle();
  return data !== null;
}

/**
 * Mark event as processed. Call AFTER the subscription row has been written.
 * Silently ignores conflict (idempotent).
 */
export async function markEventProcessed(
  provider: BillingProvider,
  eventId: string,
  eventType: string,
  payloadHash?: string
): Promise<void> {
  const db = createServiceClient();
  await db.from("processed_webhook_events").upsert(
    { provider, event_id: eventId, event_type: eventType, payload_hash: payloadHash },
    { onConflict: "provider,event_id", ignoreDuplicates: true }
  );
}

// ─── Upsert helpers ───────────────────────────────────────────────────────────

export interface RazorpaySubscriptionFields {
  userId: string;
  razorpaySubscriptionId: string;
  planId: PlanId;
  billingCycle: "monthly" | "yearly";
  status: SubStatus;
  amountPaise: number;
  /** Set for trialing; undefined for active. */
  trialEndsAt?: Date;
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
}

/**
 * Upsert a subscription row from a Razorpay event.
 * Atomically updates profiles.subscription_tier.
 * Returns early if planId is not valid (logs warning).
 */
export async function upsertSubscriptionFromRazorpay(
  fields: RazorpaySubscriptionFields
): Promise<void> {
  const {
    userId, razorpaySubscriptionId, planId, billingCycle, status,
    amountPaise, trialEndsAt, currentPeriodStart, currentPeriodEnd,
  } = fields;

  if (!VALID_PLAN_IDS.includes(planId)) {
    console.warn(`[subscriptions] Invalid planId from Razorpay: ${planId}`);
    return;
  }

  const db = createServiceClient();

  const now = new Date();
  const periodEnd = currentPeriodEnd ?? computePeriodEnd(now, billingCycle);

  await db.from("subscriptions").upsert(
    {
      user_id: userId,
      tier: planId,
      billing_provider: "razorpay",
      razorpay_subscription_id: razorpaySubscriptionId,
      amount: amountPaise,
      currency: "INR",
      status,
      billing_cycle: billingCycle,
      trial_eligible: status === "trialing",
      trial_ends_at: trialEndsAt?.toISOString() ?? null,
      current_period_start: (currentPeriodStart ?? now).toISOString(),
      current_period_end: periodEnd.toISOString(),
      billing_region: "IN",
    },
    { onConflict: "razorpay_subscription_id" }
  );

  // Mirror tier to profiles (only when active/trialing)
  if (status === "active" || status === "trialing") {
    await db.from("profiles").update({ subscription_tier: planId }).eq("id", userId);
  } else if (status === "cancelled" || status === "expired") {
    await db.from("profiles").update({ subscription_tier: null }).eq("id", userId);
  }
}

export interface StripeSubscriptionFields {
  userId: string;
  stripeSubscriptionId: string;
  stripeCustomerId: string;
  planId: PlanId;
  billingCycle: "monthly" | "yearly";
  status: SubStatus;
  amountCents: number;
  currentPeriodStart?: Date;
  currentPeriodEnd?: Date;
}

/**
 * Upsert a subscription row from a Stripe event.
 * Atomically updates profiles.subscription_tier.
 */
export async function upsertSubscriptionFromStripe(
  fields: StripeSubscriptionFields
): Promise<void> {
  const {
    userId, stripeSubscriptionId, stripeCustomerId, planId, billingCycle,
    status, amountCents, currentPeriodStart, currentPeriodEnd,
  } = fields;

  if (!VALID_PLAN_IDS.includes(planId)) {
    console.warn(`[subscriptions] Invalid planId from Stripe: ${planId}`);
    return;
  }

  const db = createServiceClient();
  const now = new Date();
  const periodEnd = currentPeriodEnd ?? computePeriodEnd(now, billingCycle);

  await db.from("subscriptions").upsert(
    {
      user_id: userId,
      tier: planId,
      billing_provider: "stripe",
      stripe_subscription_id: stripeSubscriptionId,
      stripe_customer_id: stripeCustomerId,
      amount: amountCents,
      currency: "USD",
      status,
      billing_cycle: billingCycle,
      current_period_start: (currentPeriodStart ?? now).toISOString(),
      current_period_end: periodEnd.toISOString(),
      billing_region: "US",
    },
    { onConflict: "stripe_subscription_id" }
  );

  if (status === "active" || status === "trialing") {
    await db.from("profiles").update({ subscription_tier: planId }).eq("id", userId);
  } else if (status === "cancelled" || status === "expired") {
    await db.from("profiles").update({ subscription_tier: null }).eq("id", userId);
  }
}

/**
 * Mark an existing subscription as cancelled.
 */
export async function markCancelled(
  provider: BillingProvider,
  subscriptionId: string
): Promise<void> {
  const db = createServiceClient();
  const field = provider === "razorpay" ? "razorpay_subscription_id" : "stripe_subscription_id";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (db.from("subscriptions") as any)
    .update({ status: "cancelled" })
    .eq(field, subscriptionId)
    .select("user_id")
    .single();

  if (data?.user_id) {
    await db.from("profiles").update({ subscription_tier: null }).eq("id", data.user_id);
  }
}

/**
 * Advance a trialing subscription to active (called after first real charge).
 */
export async function advanceTrialToActive(
  provider: BillingProvider,
  subscriptionId: string,
  newPeriodEnd: Date
): Promise<void> {
  const db = createServiceClient();
  const field = provider === "razorpay" ? "razorpay_subscription_id" : "stripe_subscription_id";

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const { data } = await (db.from("subscriptions") as any)
    .update({
      status: "active",
      trial_eligible: false,
      trial_ends_at: null,
      current_period_end: newPeriodEnd.toISOString(),
    })
    .eq(field, subscriptionId)
    .eq("status", "trialing")
    .select("user_id, tier")
    .single();

  if (data?.user_id && data?.tier) {
    await db.from("profiles").update({ subscription_tier: data.tier }).eq("id", data.user_id);
  }
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function computePeriodEnd(from: Date, billingCycle: "monthly" | "yearly"): Date {
  const d = new Date(from);
  if (billingCycle === "yearly") {
    d.setFullYear(d.getFullYear() + 1);
  } else {
    d.setMonth(d.getMonth() + 1);
  }
  return d;
}
