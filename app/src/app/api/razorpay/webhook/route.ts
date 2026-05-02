// Phase 2 Slice 2g-billing / commit 2 — POST /api/razorpay/webhook
//
// Razorpay → us. Unauthenticated transport; trust is established by
// HMAC-SHA256 over the raw request body bytes against the per-mode
// webhook secret (see app/src/lib/razorpay.ts). All DB writes go through
// the service-role Supabase client because:
//   1. The webhook is not in a user session, so there's no JWT for RLS.
//   2. webhook_event has no per-user RLS policy — only service_role can
//      INSERT/UPDATE there (see migration 005).
//
// Contract (architect plan §2g):
//   - 200 on success (processed OR idempotent dedup OR unhandled event).
//   - 401 on signature mismatch.
//   - 400 only on malformed payload (missing top-level event/id).
//   - 500 generic on truly unrecoverable errors. Razorpay retries non-2xx
//     so we log server-side and avoid leaking error detail.
//
// Idempotency: row is inserted into webhook_event BEFORE business logic
// runs; UNIQUE(razorpay_event_id) collision means a prior delivery
// already started/finished processing, return 200 with
// `{ ok: true, idempotent_dedup: true }`. After the business write,
// stamp `processed_at = now()` so retries can distinguish "in-flight"
// from "complete". (We don't gate on processed_at — duplicates are
// always safe no-ops thanks to the UNIQUE constraint.)
//
// Subscription events match by `razorpay_subscription_id` (the column
// on `subscriptions`). The row is created at checkout (commit 3); this
// route only UPDATEs. If the row doesn't exist (race or test gap), we
// log `subscription_not_found` and 200 — non-2xx triggers Razorpay
// retries which would flood.

import { NextRequest, NextResponse } from "next/server";
import crypto from "node:crypto";
import { createServiceClient } from "@/lib/supabase";
import { getRazorpayWebhookSecret } from "@/lib/razorpay";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// ── Types ────────────────────────────────────────────────────────────────

type SubscriptionEntity = {
  id?: string;
  current_start?: number | null;
  current_end?: number | null;
};

type PaymentEntity = {
  id?: string;
};

type RazorpayEvent = {
  id?: string;
  event?: string;
  payload?: {
    subscription?: { entity?: SubscriptionEntity };
    payment?: { entity?: PaymentEntity };
  };
};

// ── Helpers ──────────────────────────────────────────────────────────────

/**
 * Constant-time signature compare. Returns false on length mismatch
 * instead of letting `timingSafeEqual` throw.
 */
export function verifySignature(
  rawBody: string,
  signature: string,
  secret: string,
): boolean {
  if (!signature) return false;
  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");
  const a = Buffer.from(signature, "utf8");
  const b = Buffer.from(expected, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Epoch seconds → ISO timestamp string (or null if not a finite number). */
function epochToIso(epochSec: number | null | undefined): string | null {
  if (typeof epochSec !== "number" || !Number.isFinite(epochSec)) return null;
  return new Date(epochSec * 1000).toISOString();
}

// ── Handler ──────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  // 1. Read RAW body. JSON.parse must come AFTER signature verifies.
  const rawBody = await req.text();

  // 2. Resolve secret. If missing env, treat as 500 (operator error,
  //    not Razorpay's problem) — log and return generic.
  let secret: string;
  try {
    secret = getRazorpayWebhookSecret();
  } catch (exc) {
    console.error("[razorpay/webhook] missing webhook secret:", exc);
    return NextResponse.json({ error: "server misconfigured" }, { status: 500 });
  }

  // 3. Verify HMAC over the raw body bytes.
  const signature = req.headers.get("x-razorpay-signature") ?? "";
  if (!verifySignature(rawBody, signature, secret)) {
    console.warn("[razorpay/webhook] signature mismatch");
    return NextResponse.json({ error: "bad signature" }, { status: 401 });
  }

  // 4. Parse payload (signature ok → bytes are trusted shape-wise).
  let event: RazorpayEvent;
  try {
    event = JSON.parse(rawBody) as RazorpayEvent;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }

  const eventId = event.id;
  const eventType = event.event;
  if (typeof eventId !== "string" || !eventId) {
    return NextResponse.json({ error: "missing event id" }, { status: 400 });
  }
  if (typeof eventType !== "string" || !eventType) {
    return NextResponse.json({ error: "missing event type" }, { status: 400 });
  }

  const supabase = createServiceClient();

  // 5. Idempotency: insert webhook_event BEFORE processing. UNIQUE
  //    violation means a prior delivery already saw this id.
  const insertRes = await supabase
    .from("webhook_event")
    .insert({
      razorpay_event_id: eventId,
      event_type: eventType,
      payload_jsonb: event,
    });

  if (insertRes.error) {
    // PG unique_violation = SQLSTATE 23505. supabase-js exposes it on
    // `error.code` for postgrest errors.
    const code = (insertRes.error as { code?: string }).code;
    if (code === "23505") {
      console.log(
        `[razorpay/webhook] idempotent dedup event_id=${eventId} type=${eventType}`,
      );
      return NextResponse.json({ ok: true, idempotent_dedup: true });
    }
    console.error("[razorpay/webhook] webhook_event insert failed:", insertRes.error);
    return NextResponse.json({ error: "internal error" }, { status: 500 });
  }

  // 6. Business logic per event type.
  try {
    await processEvent(supabase, event);
  } catch (exc) {
    console.error(
      `[razorpay/webhook] processing failed event_id=${eventId} type=${eventType}:`,
      exc,
    );
    // Don't leak detail; do not 5xx (Razorpay retries → flood). The
    // webhook_event row is already persisted (without processed_at) so
    // the next retry will dedup; we log and return 200. If the failure
    // is transient and we want a retry, return 500 instead — but the
    // current architect plan favours "log + 200" for the same flood
    // reason that motivated 200-on-unhandled.
    return NextResponse.json({ ok: true, processing_error: true });
  }

  // 7. Stamp processed_at. Best-effort; UNIQUE on event_id already
  //    guarantees idempotency, so a failed stamp doesn't break us.
  const stampRes = await supabase
    .from("webhook_event")
    .update({ processed_at: new Date().toISOString() })
    .eq("razorpay_event_id", eventId);
  if (stampRes.error) {
    console.warn(
      `[razorpay/webhook] processed_at stamp failed event_id=${eventId}:`,
      stampRes.error,
    );
  }

  return NextResponse.json({ ok: true });
}

// ── Event dispatcher ─────────────────────────────────────────────────────

type ServiceClient = ReturnType<typeof createServiceClient>;

async function processEvent(
  supabase: ServiceClient,
  event: RazorpayEvent,
): Promise<void> {
  const eventType = event.event ?? "";
  const subEntity = event.payload?.subscription?.entity;
  const subId = subEntity?.id;

  switch (eventType) {
    case "subscription.activated": {
      if (!subId) {
        console.warn(
          "[razorpay/webhook] subscription.activated missing subscription.id",
        );
        return;
      }
      await updateSubscription(supabase, subId, {
        status: "active",
        current_period_start: epochToIso(subEntity?.current_start),
        current_period_end: epochToIso(subEntity?.current_end),
      });
      return;
    }
    case "subscription.charged": {
      if (!subId) {
        console.warn(
          "[razorpay/webhook] subscription.charged missing subscription.id",
        );
        return;
      }
      // Extend current_period_end. Status is left alone — Razorpay
      // sometimes emits .charged on already-active subs and we don't
      // want to clobber a meaningful interim status (e.g. paused).
      await updateSubscription(supabase, subId, {
        current_period_end: epochToIso(subEntity?.current_end),
      });
      return;
    }
    case "subscription.cancelled": {
      if (!subId) return;
      await updateSubscription(supabase, subId, { status: "cancelled" });
      return;
    }
    case "subscription.paused": {
      if (!subId) return;
      await updateSubscription(supabase, subId, { status: "paused" });
      return;
    }
    case "subscription.resumed": {
      if (!subId) return;
      await updateSubscription(supabase, subId, { status: "active" });
      return;
    }
    case "subscription.halted": {
      if (!subId) return;
      await updateSubscription(supabase, subId, { status: "halted" });
      return;
    }
    case "subscription.expired": {
      if (!subId) return;
      await updateSubscription(supabase, subId, { status: "expired" });
      return;
    }
    case "payment.captured": {
      // Weekly Order. Subscription rows don't move; receipt/invoice
      // territory is deferred per architect plan.
      console.log(
        `[razorpay/webhook] payment.captured payment_id=${event.payload?.payment?.entity?.id ?? "?"} (no-op)`,
      );
      return;
    }
    case "payment.failed": {
      console.log(
        `[razorpay/webhook] payment.failed payment_id=${event.payload?.payment?.entity?.id ?? "?"} (no-op)`,
      );
      return;
    }
    default: {
      // Razorpay retries non-2xx. Unknown event → log + 200, never 4xx.
      console.log(`[razorpay/webhook] unhandled event type=${eventType}`);
      return;
    }
  }
}

/**
 * UPDATE subscriptions row by razorpay_subscription_id. If 0 rows are
 * affected (row doesn't exist yet — race with checkout, or test gap)
 * we log structured and return without raising; the caller still 200s
 * so Razorpay doesn't retry-flood.
 *
 * Drops null fields so a partial update (e.g. .charged with only
 * current_period_end) doesn't accidentally clobber other columns with
 * NULLs from missing payload fields.
 */
async function updateSubscription(
  supabase: ServiceClient,
  subscriptionId: string,
  fields: {
    status?: string;
    current_period_start?: string | null;
    current_period_end?: string | null;
  },
): Promise<void> {
  const update: Record<string, string> = {};
  if (typeof fields.status === "string") update.status = fields.status;
  if (typeof fields.current_period_start === "string")
    update.current_period_start = fields.current_period_start;
  if (typeof fields.current_period_end === "string")
    update.current_period_end = fields.current_period_end;

  if (Object.keys(update).length === 0) {
    console.warn(
      `[razorpay/webhook] update skipped (no fields) sub_id=${subscriptionId}`,
    );
    return;
  }

  const res = await supabase
    .from("subscriptions")
    .update(update)
    .eq("razorpay_subscription_id", subscriptionId)
    .select("id");

  if (res.error) {
    // Surface to caller's catch — the route logs + returns 200.
    throw new Error(
      `subscriptions update failed: ${res.error.message}`,
    );
  }
  if (!res.data || res.data.length === 0) {
    console.warn(
      `[razorpay/webhook] subscription_not_found sub_id=${subscriptionId} fields=${JSON.stringify(update)}`,
    );
  }
}
