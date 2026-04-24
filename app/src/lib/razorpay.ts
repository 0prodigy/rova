/**
 * Razorpay billing library — INR subscriptions with 7-day trial.
 *
 * Inspired by Razorpay-node README + razorpay-trial-mandate-2026 research.
 * All amounts in integer paise (smallest unit). Never float.
 */

import RazorpayModule from "razorpay";
import crypto from "crypto";
import { PRICING, type PlanId } from "@/lib/pricing";

// Handle CJS default export.
const Razorpay = (RazorpayModule as any).default || RazorpayModule;

// ─── Client factory ────────────────────────────────────────────────────────────

let _instance: InstanceType<typeof Razorpay> | null = null;

export function createRazorpayInstance() {
  if (_instance) return _instance;
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keyId || !keySecret) {
    throw new Error("Missing Razorpay environment variables (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)");
  }
  _instance = new Razorpay({ key_id: keyId, key_secret: keySecret });
  return _instance;
}

// ─── Orders (one-time payments — legacy, kept for backward compat) ─────────────

export async function createOrder(
  amount: number,   // paise
  currency: string,
  receipt: string,
  notes?: Record<string, string>
) {
  const rzp = createRazorpayInstance();
  try {
    return await rzp.orders.create({ amount, currency, receipt, notes: notes ?? {} });
  } catch (err: any) {
    const description = err?.error?.description ?? err?.message ?? "Unknown Razorpay error";
    const code = err?.error?.code ?? err?.statusCode ?? "UNKNOWN";
    console.error("Razorpay createOrder failed:", { code, description });
    throw new Error(`Razorpay error (${code}): ${description}`);
  }
}

// ─── Plans ────────────────────────────────────────────────────────────────────

export interface CreatePlanOptions {
  planId: PlanId;
  billingCycle: "monthly" | "yearly";
}

/**
 * Create a Razorpay plan for the given tier + cycle.
 * Amount derived from pricing.ts (paise). One-time setup; store returned plan_id
 * in env (RAZORPAY_PLAN_LAUNCH_MONTHLY etc.) for subsequent subscriptions.
 */
export async function createPlan({ planId, billingCycle }: CreatePlanOptions) {
  const rzp = createRazorpayInstance();
  const inrPrices = PRICING[planId].inr;
  const amountInr = billingCycle === "monthly" ? inrPrices.m : inrPrices.y;
  const amountPaise = amountInr * 100; // integer, no float

  const period = billingCycle === "monthly" ? "monthly" : "yearly";

  const plan = await rzp.plans.create({
    period,
    interval: 1,
    item: {
      name: `Rova ${planId.charAt(0).toUpperCase() + planId.slice(1)} — ${billingCycle}`,
      amount: amountPaise,
      currency: "INR",
      description: `Rova ${planId} tier, billed ${billingCycle}`,
    },
  });

  return plan;
}

// ─── Subscriptions ────────────────────────────────────────────────────────────

export interface CreateSubscriptionOptions {
  userId: string;
  planId: PlanId;
  billingCycle: "monthly" | "yearly";
  /** Pass true for Launch 7-day trial. Adds start_at = now + 7 days. */
  withTrial?: boolean;
  /** Number of billing cycles. Defaults 12 (monthly) / 1 (yearly). */
  totalCount?: number;
  /** Customer email for notifications. */
  email?: string;
}

/**
 * Create a Razorpay subscription. For trial, sets start_at 7 days ahead
 * so Razorpay does the mandate auth (₹1) now and charges on day 8.
 *
 * Returns the Razorpay subscription object + the computed trial end timestamp.
 */
export async function createSubscriptionWithTrial(opts: CreateSubscriptionOptions) {
  const { userId, planId, billingCycle, withTrial = false, totalCount, email } = opts;

  // Resolve plan ID from env
  const planEnvKey = billingCycle === "monthly"
    ? `RAZORPAY_PLAN_${planId.toUpperCase()}_MONTHLY`
    : `RAZORPAY_PLAN_${planId.toUpperCase()}_YEARLY`;
  const razorpayPlanId = process.env[planEnvKey];

  if (!razorpayPlanId) {
    throw new Error(
      `Razorpay plan ID not configured: ${planEnvKey}. ` +
      `Create a plan via POST /api/payments/razorpay/create-plan and set the env var.`
    );
  }

  const rzp = createRazorpayInstance();

  const now = Math.floor(Date.now() / 1000);
  const trialDays = 7;
  const startAt = withTrial ? now + trialDays * 86400 : undefined;
  const trialEndsAt = withTrial ? new Date((now + trialDays * 86400) * 1000) : undefined;

  const defaultCount = billingCycle === "monthly" ? 12 : 1;

  const subscriptionPayload: Record<string, unknown> = {
    plan_id: razorpayPlanId,
    quantity: 1,
    total_count: totalCount ?? defaultCount,
    notes: {
      user_id: userId,
      plan_id: planId,
      billing_cycle: billingCycle,
      is_trial: withTrial ? "true" : "false",
    },
  };

  if (startAt) {
    subscriptionPayload.start_at = startAt;
    // ₹1 auth charge to register e-mandate during trial
    subscriptionPayload.addons = [{ item: { amount: 100, unit: "count" } }];
  }

  if (email) {
    subscriptionPayload.customer_notify = 1;
  }

  const subscription = await rzp.subscriptions.create(subscriptionPayload as any);

  return { subscription, trialEndsAt };
}

/**
 * Fetch a Razorpay subscription by ID.
 */
export async function fetchSubscription(subscriptionId: string) {
  const rzp = createRazorpayInstance();
  return rzp.subscriptions.fetch(subscriptionId);
}

/**
 * Cancel a Razorpay subscription immediately.
 */
export async function cancelSubscription(
  subscriptionId: string,
  cancelAtCycleEnd = false
) {
  const rzp = createRazorpayInstance();
  // razorpay SDK: cancel(id, cancelAtPeriodEnd)
  return (rzp.subscriptions as any).cancel(subscriptionId, cancelAtCycleEnd);
}

// ─── Signature verification ────────────────────────────────────────────────────

/** Verify payment signature (order+payment flow, legacy one-time). */
export function verifyPayment(
  orderId: string,
  paymentId: string,
  signature: string
): boolean {
  const keySecret = process.env.RAZORPAY_KEY_SECRET;
  if (!keySecret) throw new Error("Missing RAZORPAY_KEY_SECRET");
  const body = `${orderId}|${paymentId}`;
  const expected = crypto
    .createHmac("sha256", keySecret)
    .update(body)
    .digest("hex");
  return expected === signature;
}

/**
 * Verify Razorpay webhook HMAC signature.
 * In production RAZORPAY_WEBHOOK_SECRET must be set; throws if absent.
 */
export function verifyWebhookSignature(
  body: string,
  signature: string,
  secret?: string
): boolean {
  const s = secret ?? process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!s) {
    if (process.env.NODE_ENV === "production") {
      throw new Error(
        "RAZORPAY_WEBHOOK_SECRET is required in production. Set it in your environment."
      );
    }
    // In dev without secret: warn but allow through (not safe for prod)
    console.warn("[razorpay] RAZORPAY_WEBHOOK_SECRET not set — skipping webhook verification (dev only)");
    return true;
  }
  const expected = crypto.createHmac("sha256", s).update(body).digest("hex");
  return expected === signature;
}

// ─── Tier helpers ─────────────────────────────────────────────────────────────

/** Map razorpay subscription status to our DB status column. */
export function razorpayStatusToDbStatus(
  rzpStatus: string
): "trialing" | "active" | "pending" | "cancelled" | "expired" {
  switch (rzpStatus) {
    case "authenticated": return "trialing";
    case "active":
    case "charged":       return "active";
    case "pending":       return "pending";
    case "halted":        return "expired";
    case "cancelled":     return "cancelled";
    case "paused":        return "pending";
    default:              return "pending";
  }
}

// ─── Legacy PRICING_TIERS (for backward compat with create-order route) ────────
// Brief 12 is the authoritative source (lib/pricing.ts). This stub keeps old
// callers compiling. Do not add new code referencing PRICING_TIERS.
export type PricingTier = "launch" | "growth" | "scale";

/** @deprecated Use lib/pricing.ts PRICING_TIERS instead. */
export const PRICING_TIERS = {
  launch: { name: "Launch", monthlyPrice: 1599, yearlyPrice: 15990, accounts: 2, aiGenerations: 100 },
  growth: { name: "Growth", monthlyPrice: 3299, yearlyPrice: 32990, accounts: 6, aiGenerations: 500 },
  scale:  { name: "Scale",  monthlyPrice: 6599, yearlyPrice: 65990, accounts: 14, aiGenerations: -1 },
} as const;
