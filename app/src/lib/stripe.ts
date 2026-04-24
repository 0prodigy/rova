/**
 * Stripe billing library — USD subscriptions, env-gated.
 *
 * When STRIPE_SECRET_KEY is absent, isStripeEnabled() returns false and
 * all Stripe routes return 503 {error:"stripe_disabled"}.
 *
 * Inspired by stripe-samples/checkout-single-subscription (adapted for Next.js 16).
 * Stripe SDK is NOT in package.json — import is dynamic + type-only so the
 * bundle compiles even when stripe is not installed.
 */

import { PRICING, type PlanId } from "@/lib/pricing";

// ─── Gate ─────────────────────────────────────────────────────────────────────

export function isStripeEnabled(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY);
}

export const STRIPE_DISABLED_RESPONSE = {
  error: "stripe_disabled",
  waitlist_url: "/api/waitlist/usd",
  message: "USD payments rolling out shortly. Join the waitlist or pay in INR via Razorpay.",
} as const;

// ─── Client factory (memoised) ────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type StripeInstance = any;

let _stripeInstance: StripeInstance | null = null;

/**
 * Returns a Stripe SDK instance, or null if Stripe is disabled or not installed.
 * Memoised to avoid re-instantiation.
 * Safe to call even when stripe npm package is absent — returns null.
 */
export async function getStripe(): Promise<StripeInstance | null> {
  if (!isStripeEnabled()) return null;
  if (_stripeInstance) return _stripeInstance;
  // Dynamic import so module load succeeds when stripe pkg absent.
  // Using Function constructor to avoid TypeScript resolving the module path at compile time.
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval, no-new-func
    const dynamicImport = new Function("specifier", "return import(specifier)");
    const mod = await dynamicImport("stripe");
    const Stripe = mod.default ?? mod;
    _stripeInstance = new Stripe(process.env.STRIPE_SECRET_KEY!, {
      apiVersion: "2024-12-18.acacia",
      typescript: true,
    });
    return _stripeInstance;
  } catch {
    // stripe package not installed — treat as disabled
    console.warn("[stripe] Package not installed. Install stripe with: npm install stripe");
    return null;
  }
}

// ─── Price-ID helpers ─────────────────────────────────────────────────────────

/** Resolve Stripe price ID from env var. Throws if not configured. */
export function getStripePriceId(planId: PlanId, billingCycle: "monthly" | "yearly"): string {
  const cycle = billingCycle === "monthly" ? "MONTHLY" : "YEARLY";
  const envKey = `STRIPE_PRICE_${planId.toUpperCase()}_${cycle}`;
  const priceId = process.env[envKey];
  if (!priceId) {
    throw new Error(
      `Stripe price ID not configured: ${envKey}. ` +
      `Create prices in Stripe dashboard and set the env var.`
    );
  }
  return priceId;
}

// ─── Customer helpers ─────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function createOrRetrieveStripeCustomer(
  stripe: any,
  userId: string,
  email: string | undefined,
  existingCustomerId: string | null
): Promise<string> {
  if (existingCustomerId) return existingCustomerId;
  const customer = await stripe.customers.create({
    email,
    metadata: { user_id: userId },
  });
  return customer.id;
}

// ─── Checkout session ─────────────────────────────────────────────────────────

export interface CreateCheckoutSessionOptions {
  stripe: any;
  userId: string;
  email: string | undefined;
  planId: PlanId;
  billingCycle: "monthly" | "yearly";
  withTrial: boolean;
  existingCustomerId: string | null;
  successUrl: string;
  cancelUrl: string;
}

export async function createCheckoutSession(opts: CreateCheckoutSessionOptions) {
  const {
    stripe, userId, email, planId, billingCycle, withTrial,
    existingCustomerId, successUrl, cancelUrl,
  } = opts;

  const customerId = await createOrRetrieveStripeCustomer(stripe, userId, email, existingCustomerId);
  const priceId = getStripePriceId(planId, billingCycle);

  const sessionParams: Record<string, unknown> = {
    payment_method_types: ["card"],
    mode: "subscription",
    customer: customerId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    metadata: {
      user_id: userId,
      plan_id: planId,
      billing_cycle: billingCycle,
    },
    subscription_data: {
      metadata: { user_id: userId, plan_id: planId, billing_cycle: billingCycle },
    },
  };

  // Trial only for Launch plan
  if (withTrial && planId === "launch") {
    (sessionParams.subscription_data as any).trial_period_days = 7;
  }

  return stripe.checkout.sessions.create(sessionParams);
}

// ─── Billing portal ────────────────────────────────────────────────────────────

export async function createBillingPortalSession(
  stripe: any,
  customerId: string,
  returnUrl: string
) {
  return stripe.billingPortal.sessions.create({
    customer: customerId,
    return_url: returnUrl,
  });
}

// ─── Webhook signature ────────────────────────────────────────────────────────

/**
 * Verify Stripe webhook signature.
 * rawBody must be the raw request text — must NOT be JSON.parsed.
 */
export function constructStripeEvent(
  stripe: any,
  rawBody: string,
  signature: string
) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error("STRIPE_WEBHOOK_SECRET is not set");
  }
  return stripe.webhooks.constructEvent(rawBody, signature, secret);
}

// ─── Amount helper ────────────────────────────────────────────────────────────

/** Return USD amount in cents (integer). Never float. */
export function usdCents(planId: PlanId, billingCycle: "monthly" | "yearly"): number {
  const cycle = billingCycle === "monthly" ? "m" : "y";
  return PRICING[planId].usd[cycle] * 100;
}
