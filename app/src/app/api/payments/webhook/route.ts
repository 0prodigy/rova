/**
 * POST /api/payments/webhook  [LEGACY — redirects to new razorpay webhook handler]
 *
 * Kept for backward compatibility in case existing Razorpay dashboard webhook
 * URLs point here. Forwards to the hardened handler logic directly.
 *
 * New Razorpay webhooks should be configured to POST /api/payments/razorpay/webhook.
 */

import { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  // Re-read the raw body and forward to the hardened razorpay webhook handler
  const rawBody = await request.text();

  // Reconstruct a synthetic request with the same headers + body
  const forwarded = new Request(
    new URL("/api/payments/razorpay/webhook", request.url),
    {
      method: "POST",
      headers: request.headers,
      body: rawBody,
    }
  );

  // Dynamically import the new handler to avoid circular dep
  const { POST: razorpayWebhook } = await import(
    "@/app/api/payments/razorpay/webhook/route"
  );

  return razorpayWebhook(forwarded);
}
