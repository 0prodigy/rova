# Runbook — razorpay-setup

## When to use this runbook

After applying migration 010 the `plans` table contains rows with placeholder
Razorpay plan ids (`plan_test_seed_<slug>`). Real subscriptions can't be
created against placeholders. This runbook walks the operator through the
Razorpay dashboard work to replace them. `task_kind: razorpay-setup`.

## Test-mode setup (do this first, always)

1. Sign in to the [Razorpay dashboard](https://dashboard.razorpay.com/) and
   toggle **Test Mode** in the top-right. Every step below stays in test mode.
2. **API keys.** Settings → API Keys → Generate Test Key. Copy `key_id` +
   `key_secret` into worktree-local `.env`:
   ```
   RAZORPAY_KEY_ID_TEST=rzp_test_...
   RAZORPAY_KEY_SECRET_TEST=...
   ```
3. **Webhook secret.** Settings → Webhooks → Add New Webhook.
   - URL: `https://<your-tunnel-or-prod-url>/api/razorpay/webhook`
     (for local dev use `cloudflared`, `ngrok`, or
     `npx untun tunnel http://localhost:3000`).
   - Events: subscribe to **all** of `subscription.activated`,
     `subscription.charged`, `subscription.cancelled`, `subscription.paused`,
     `subscription.resumed`, `subscription.halted`, `subscription.expired`,
     `payment.captured`, `payment.failed`.
   - Set the secret. Razorpay generates one — copy it into env:
     ```
     RAZORPAY_WEBHOOK_SECRET_TEST=<the secret>
     ```
4. **Plans.** Subscriptions → Plans → Create Plan. Repeat for `pro_monthly`
   (₹1499 / monthly) and `pro_annual` (₹14999 / annual). Skip `weekly`
   (it's a one-off Order, not a Plan) and `free` / `enterprise` (no
   Razorpay-side row needed). After each, copy the resulting `plan_id`
   (`plan_LX...`) and update the matching row in Postgres:
   ```sql
   UPDATE public.plans
      SET razorpay_plan_id_test = '<plan_id from dashboard>'
    WHERE slug = 'pro_monthly';
   ```
   Same for `pro_annual`. Leave `weekly`'s placeholder — Slice 2g's
   `/api/razorpay/checkout` for `weekly` creates an Order on the fly,
   the plan-id column is unused for that tier.

## Test cards

Razorpay's test mode accepts these (no real charge, succeeds on any
expiry / CVV):

| Brand | Number              | Outcome  |
|-------|---------------------|----------|
| Visa  | 4111 1111 1111 1111 | success  |
| Visa  | 5267 3181 8797 5449 | success  |
| Failure | 5104 0600 0000 0008 | failed |

Full list: <https://razorpay.com/docs/payments/payments/test-card-details/>.

## Test → live flow

1. Verify a full subscription end-to-end in test mode: settings page →
   "Upgrade to Pro Monthly" → Razorpay-hosted checkout → enter test card
   → webhook lands → row in `subscriptions` flips to `status='active'`.
2. Repeat the dashboard work in **Live Mode** (toggle off Test Mode).
   Generate live keys, configure live webhook URL + secret, create
   matching live plans.
3. Update `razorpay_plan_id_live` columns:
   ```sql
   UPDATE public.plans SET razorpay_plan_id_live = '<live plan_id>' WHERE slug = 'pro_monthly';
   ```
4. Set `RAZORPAY_MODE=live` and the `RAZORPAY_*_LIVE` env vars in the
   production deploy. Restart.

## Known failure modes

- **Webhook signature mismatch.** The webhook handler verifies HMAC-SHA256
  against the env's `RAZORPAY_WEBHOOK_SECRET_<MODE>`. If the secret was
  rotated in the dashboard but not in env, every webhook 401s. Re-copy.
- **Wrong mode in env.** `RAZORPAY_MODE=test` but live keys present (or
  vice versa) silently picks the wrong client because the credential
  fallback in `app/src/lib/razorpay.ts` accepts the legacy plain
  `RAZORPAY_KEY_ID`. Set the mode-suffixed env vars explicitly.
- **Placeholder plan id.** Calling `/api/razorpay/checkout` with
  `slug=pro_monthly` while `razorpay_plan_id_test='plan_test_seed_pro_monthly'`
  fails with Razorpay "plan_id invalid". Replace via the SQL above.

## Last updated

2026-05-02
