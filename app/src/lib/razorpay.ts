// Phase 2 Slice 2b — server-side Razorpay client (env-mode-aware).
//
// The architect plan §2g splits Razorpay credentials into test/live pairs and
// selects between them with `RAZORPAY_MODE`. This module is the single egress
// point — anything in app/ that talks to Razorpay imports `getRazorpayClient`
// from here, never `new Razorpay({...})` directly. Slice 2b ships the wiring;
// the webhook handler + checkout UI land in Slice 2g.
//
// Env precedence:
//   RAZORPAY_MODE=test  → RAZORPAY_KEY_ID_TEST + RAZORPAY_KEY_SECRET_TEST
//   RAZORPAY_MODE=live  → RAZORPAY_KEY_ID_LIVE + RAZORPAY_KEY_SECRET_LIVE
//   RAZORPAY_MODE unset → defaults to "test"
//
// Backwards compat: if the mode-specific keys are absent, we fall back to the
// legacy plain `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` (the user's existing
// env shape) so Slice 2b doesn't force a credential rotation.
//
// Server-only. Never import this from a Client Component.
import Razorpay from "razorpay";

export type RazorpayMode = "test" | "live";

export type RazorpayCreds = {
  keyId: string;
  keySecret: string;
  mode: RazorpayMode;
};

function readMode(): RazorpayMode {
  const raw = (process.env.RAZORPAY_MODE ?? "test").toLowerCase();
  if (raw !== "test" && raw !== "live") {
    throw new Error(
      `RAZORPAY_MODE must be 'test' or 'live'; got '${process.env.RAZORPAY_MODE}'`,
    );
  }
  return raw;
}

/**
 * Read mode-aware credentials from env. Throws if the selected mode's keys
 * are missing AND the legacy fallback keys are also missing.
 */
export function readRazorpayCreds(): RazorpayCreds {
  const mode = readMode();
  const suffix = mode === "test" ? "TEST" : "LIVE";

  const keyId =
    process.env[`RAZORPAY_KEY_ID_${suffix}`] ?? process.env.RAZORPAY_KEY_ID;
  const keySecret =
    process.env[`RAZORPAY_KEY_SECRET_${suffix}`] ?? process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret) {
    throw new Error(
      `Razorpay (${mode}) credentials missing. Set RAZORPAY_KEY_ID_${suffix} ` +
        `+ RAZORPAY_KEY_SECRET_${suffix} (or the legacy RAZORPAY_KEY_ID/_SECRET pair).`,
    );
  }

  return { keyId, keySecret, mode };
}

let cachedClient: Razorpay | null = null;
let cachedMode: RazorpayMode | null = null;

/**
 * Returns a Razorpay client configured from the current env-mode. Memoised
 * across requests within a single process; if RAZORPAY_MODE flips at runtime
 * the cache is rebuilt.
 *
 * Throws if credentials are missing — callers that want a soft path should
 * wrap in try/catch (e.g. settings UI in 2g shows "billing not configured").
 */
export function getRazorpayClient(): Razorpay {
  const creds = readRazorpayCreds();
  if (cachedClient && cachedMode === creds.mode) return cachedClient;
  cachedClient = new Razorpay({
    key_id: creds.keyId,
    key_secret: creds.keySecret,
  });
  cachedMode = creds.mode;
  return cachedClient;
}

/**
 * Webhook signature verification secret (per-mode). Razorpay configures one
 * webhook URL per environment — keep the secret separated to avoid live
 * webhooks being verified against test secrets and vice versa.
 */
export function getRazorpayWebhookSecret(): string {
  const mode = readMode();
  const suffix = mode === "test" ? "TEST" : "LIVE";
  const secret =
    process.env[`RAZORPAY_WEBHOOK_SECRET_${suffix}`] ??
    process.env.RAZORPAY_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error(
      `RAZORPAY_WEBHOOK_SECRET_${suffix} (or legacy RAZORPAY_WEBHOOK_SECRET) ` +
        "is required for webhook signature verification.",
    );
  }
  return secret;
}

/**
 * Selects the right `razorpay_plan_id_*` column off a public.plans row based
 * on the current env-mode. Used by the Slice 2g checkout flow.
 */
export function pickPlanRazorpayId(plan: {
  razorpay_plan_id_test?: string | null;
  razorpay_plan_id_live?: string | null;
}): string {
  const mode = readMode();
  const id = mode === "test" ? plan.razorpay_plan_id_test : plan.razorpay_plan_id_live;
  if (!id) {
    throw new Error(`plan has no razorpay_plan_id_${mode} configured`);
  }
  return id;
}
