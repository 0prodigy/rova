/**
 * POST /api/payments/razorpay/webhook
 *
 * Handles Razorpay subscription lifecycle events.
 * Next.js 16 raw-body pattern: export runtime='nodejs' + await req.text().
 *
 * Events handled:
 *   subscription.authenticated — mandate auth complete, trial started
 *   subscription.activated     — trial ended, billing started
 *   subscription.charged       — charge successfully captured
 *   subscription.pending       — charge failed, retrying
 *   subscription.halted        — all retries failed, access suspended
 *   subscription.cancelled     — user or system cancelled
 *   payment.failed             — payment failed (generic)
 *
 * Idempotency: event_id deduped via processed_webhook_events table.
 * Signature verified BEFORE any DB write.
 */

import crypto from "crypto";
import { verifyWebhookSignature, razorpayStatusToDbStatus } from "@/lib/razorpay";
import {
  isEventAlreadyProcessed,
  markEventProcessed,
  upsertSubscriptionFromRazorpay,
  markCancelled,
  advanceTrialToActive,
} from "@/lib/subscriptions";
import { type PlanId, VALID_PLAN_IDS } from "@/lib/pricing";
import { createServiceClient } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  // ── 1. Read raw body (must be text for HMAC) ───────────────────────────────
  const rawBody = await request.text();
  const signature = request.headers.get("x-razorpay-signature") ?? "";

  // ── 2. Verify signature BEFORE any DB write ────────────────────────────────
  try {
    const valid = verifyWebhookSignature(rawBody, signature);
    if (!valid) {
      return Response.json({ error: "Invalid signature" }, { status: 400 });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Signature error";
    return Response.json({ error: msg }, { status: 400 });
  }

  let event: Record<string, any>;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const eventId: string = event.id ?? event.account_id ?? "";
  const eventType: string = event.event ?? "";

  if (!eventId) {
    // Razorpay always sends an id; if missing, acknowledge to avoid retries
    return Response.json({ received: true });
  }

  // ── 3. Idempotency check ──────────────────────────────────────────────────
  const alreadyProcessed = await isEventAlreadyProcessed("razorpay", eventId);
  if (alreadyProcessed) {
    return Response.json({ received: true, skipped: true });
  }

  // ── 4. Process event ──────────────────────────────────────────────────────
  try {
    const payloadHash = crypto.createHash("sha256").update(rawBody).digest("hex");

    switch (eventType) {
      case "subscription.authenticated": {
        await handleAuthenticated(event);
        break;
      }
      case "subscription.activated": {
        await handleActivated(event);
        break;
      }
      case "subscription.charged": {
        await handleCharged(event);
        break;
      }
      case "subscription.pending": {
        await handlePending(event);
        break;
      }
      case "subscription.halted": {
        await handleHalted(event);
        break;
      }
      case "subscription.cancelled": {
        await handleCancelled(event);
        break;
      }
      case "payment.failed": {
        await handlePaymentFailed(event);
        break;
      }
      default:
        // Acknowledge unhandled events
        break;
    }

    await markEventProcessed("razorpay", eventId, eventType, payloadHash);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : "Webhook processing failed";
    console.error(`[razorpay/webhook] ${eventType} processing error:`, err);
    return Response.json({ error: msg }, { status: 500 });
  }

  return Response.json({ received: true });
}

// ─── Event handlers ────────────────────────────────────────────────────────────

async function getSubscriptionRow(razorpaySubId: string) {
  const db = createServiceClient();
  const { data } = await db
    .from("subscriptions")
    .select("user_id, tier, billing_cycle, amount")
    .eq("razorpay_subscription_id", razorpaySubId)
    .maybeSingle();
  return data;
}

async function handleAuthenticated(event: Record<string, any>) {
  // subscription.authenticated: mandate registered; trial started
  const sub = event.payload?.subscription?.entity ?? {};
  const razorpaySubId: string = sub.id ?? "";
  const notes = sub.notes ?? {};
  const userId: string = notes.user_id ?? "";
  const planId: PlanId = (notes.plan_id as PlanId) ?? "launch";
  const billingCycle: "monthly" | "yearly" = notes.billing_cycle === "yearly" ? "yearly" : "monthly";

  if (!userId || !VALID_PLAN_IDS.includes(planId)) return;

  const trialDays = 7;
  const trialEndsAt = new Date(Date.now() + trialDays * 86400 * 1000);

  await upsertSubscriptionFromRazorpay({
    userId,
    razorpaySubscriptionId: razorpaySubId,
    planId,
    billingCycle,
    status: "trialing",
    amountPaise: 0,
    trialEndsAt,
    currentPeriodStart: new Date(),
    currentPeriodEnd: trialEndsAt,
  });
}

async function handleActivated(event: Record<string, any>) {
  // subscription.activated: trial ended, auto-charge initiated
  const sub = event.payload?.subscription?.entity ?? {};
  const razorpaySubId: string = sub.id ?? "";
  const notes = sub.notes ?? {};
  const userId: string = notes.user_id ?? "";
  const planId: PlanId = (notes.plan_id as PlanId) ?? "launch";
  const billingCycle: "monthly" | "yearly" = notes.billing_cycle === "yearly" ? "yearly" : "monthly";

  if (!userId || !VALID_PLAN_IDS.includes(planId)) return;

  const periodEnd = sub.current_end
    ? new Date(sub.current_end * 1000)
    : computePeriodEnd(new Date(), billingCycle);

  await upsertSubscriptionFromRazorpay({
    userId,
    razorpaySubscriptionId: razorpaySubId,
    planId,
    billingCycle,
    status: "pending", // will flip to active on subscription.charged
    amountPaise: sub.charge_at ? 0 : 0,
    currentPeriodStart: new Date(),
    currentPeriodEnd: periodEnd,
  });
}

async function handleCharged(event: Record<string, any>) {
  // subscription.charged: payment captured successfully
  const sub = event.payload?.subscription?.entity ?? {};
  const payment = event.payload?.payment?.entity ?? {};
  const razorpaySubId: string = sub.id ?? "";
  const notes = sub.notes ?? {};
  const userId: string = notes.user_id ?? "";
  const planId: PlanId = (notes.plan_id as PlanId) ?? "launch";
  const billingCycle: "monthly" | "yearly" = notes.billing_cycle === "yearly" ? "yearly" : "monthly";

  if (!userId || !VALID_PLAN_IDS.includes(planId)) return;

  const amountPaise: number = payment.amount ?? 0;
  const periodStart = sub.current_start
    ? new Date(sub.current_start * 1000)
    : new Date();
  const periodEnd = sub.current_end
    ? new Date(sub.current_end * 1000)
    : computePeriodEnd(new Date(), billingCycle);

  // Try to advance trial → active first; then full upsert as fallback
  const advanced = await tryAdvanceTrial("razorpay", razorpaySubId, periodEnd);
  if (!advanced) {
    await upsertSubscriptionFromRazorpay({
      userId,
      razorpaySubscriptionId: razorpaySubId,
      planId,
      billingCycle,
      status: "active",
      amountPaise,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
    });
  }
}

async function handlePending(event: Record<string, any>) {
  // subscription.pending: charge failed, retrying (T+1, T+2, T+3)
  const sub = event.payload?.subscription?.entity ?? {};
  const razorpaySubId: string = sub.id ?? "";
  const row = await getSubscriptionRow(razorpaySubId);
  if (!row) return;

  const db = createServiceClient();
  await db
    .from("subscriptions")
    .update({ status: "pending" })
    .eq("razorpay_subscription_id", razorpaySubId);
}

async function handleHalted(event: Record<string, any>) {
  // subscription.halted: all retries failed; suspend access
  const sub = event.payload?.subscription?.entity ?? {};
  const razorpaySubId: string = sub.id ?? "";
  const row = await getSubscriptionRow(razorpaySubId);
  if (!row) return;

  const db = createServiceClient();
  await db
    .from("subscriptions")
    .update({ status: "expired" })
    .eq("razorpay_subscription_id", razorpaySubId);

  await db
    .from("profiles")
    .update({ subscription_tier: null })
    .eq("id", row.user_id);
}

async function handleCancelled(event: Record<string, any>) {
  const sub = event.payload?.subscription?.entity ?? {};
  const razorpaySubId: string = sub.id ?? "";
  if (razorpaySubId) {
    await markCancelled("razorpay", razorpaySubId);
  }
}

async function handlePaymentFailed(event: Record<string, any>) {
  // payment.failed on a subscription — update subscription pending
  const payment = event.payload?.payment?.entity ?? {};
  const subscriptionId: string = payment.subscription_id ?? "";
  if (!subscriptionId) return;

  const db = createServiceClient();
  await db
    .from("subscriptions")
    .update({ status: "pending" })
    .eq("razorpay_subscription_id", subscriptionId);
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function tryAdvanceTrial(
  provider: "razorpay",
  subscriptionId: string,
  newPeriodEnd: Date
): Promise<boolean> {
  try {
    await advanceTrialToActive(provider, subscriptionId, newPeriodEnd);
    return true;
  } catch {
    return false;
  }
}

function computePeriodEnd(from: Date, billingCycle: "monthly" | "yearly"): Date {
  const d = new Date(from);
  if (billingCycle === "yearly") d.setFullYear(d.getFullYear() + 1);
  else d.setMonth(d.getMonth() + 1);
  return d;
}
