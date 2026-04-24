# Razorpay Trial + Mandate Integration for SocialClaw (April 2026)

**Goal**: Implement a 7-day free trial of Launch tier (₹1,599/month) with auto-charge on day 8 via RBI e-mandate.

---

## 1. Razorpay Subscriptions API: Native Trial Support

**Yes**, trial periods are natively supported. Set a **future `start_at` timestamp** to create the trial window.

### Key Parameters
- **`start_at`** (Unix timestamp): When billing should begin. If omitted, subscription starts immediately after auth.
- **`total_count`**: Number of billing cycles (e.g., 12 for annual plan).
- **`addons`**: Optional trial auth charge (typically ₹0–₹1 for mandate registration).

### Trial Flow
1. User subscribes → authentication charge (₹0–₹1) deducted immediately.
2. Trial period runs from now until `start_at`.
3. On `start_at`, auto-charge ₹1,599 without further user action.

**Docs**: [Create Subscriptions - Razorpay](https://razorpay.com/docs/payments/subscriptions/create/?preferred-country=US) | [Subscriptions Workflow](https://razorpay.com/docs/payments/subscriptions/workflow/?preferred-country=IN)

---

## 2. RBI E-Mandate & Auto-Charge Flow (2026)

### Auth Transaction (Trial Start)
- **Amount**: ₹1 (or ₹0 if no addon) — auto-refunded after mandate registration.
- **Purpose**: Initiates e-mandate standing instruction with RBI.
- **Notification**: Customer receives 24h notice before each debit.
- **Limit Tier**: ₹15,000 default; ₹1+ Lakh for specific categories (insurance, mutual funds, credit card bills).

### Auto-Charge (Day 8)
Razorpay automatically triggers ₹1,599 debit without additional user action:
- RBI rules allow debit only if e-mandate is approved.
- Charge happens via registered card/payment instrument.
- Failure → 3-day retry loop (T+1, T+2, T+3).

### UPI Autopay Alternative (2026)
If user prefers UPI over card:
- Razorpay now supports **UPI 2.0 Autopay** for recurring debits.
- User grants mandate via UPI PIN (no card needed).
- Split-tier limits: ₹15K standard; ₹1L for Insurance/SIP.
- Retries: Original attempt + max 3 retries.

**Docs**: [RBI E-Mandate Regulations](https://razorpay.com/blog/rbi-e-mandate-regulations/) | [UPI Autopay 2026 Guide](https://razorpay.com/blog/master-recurring-payments-upi-autopay-guide) | [Mandate HQ](https://razorpay.com/docs/announcements/rbi-card-mandate-guidelines/subscriptions/mandatehq-faqs/)

---

## 3. Webhook Events

### Core Subscription Events
- **`subscription.authenticated`**: Auth charge (₹1) processed; mandate registered.
- **`subscription.activated`**: Trial ends, auto-charge ₹1,599 initiates.
- **`subscription.charged`**: Charge successfully captured (day 8 & recurring).
- **`subscription.pending`**: Charge failed; retries in progress (T+1, T+2, T+3).
- **`subscription.halted`**: All 3 retries failed; subscription paused.
- **`subscription.cancelled`**: User or system cancelled subscription.
- **`subscription.paused` / `subscription.resumed`**: Manually paused/resumed.

### Payload Structure (example: `subscription.authenticated`)
```json
{
  "id": "sub_00000000000001",
  "plan_id": "plan_00000000000001",
  "customer_id": "cust_00000000000001",
  "status": "authenticated",
  "current_start": 1713365400,
  "current_end": 1721141400,
  "ended_at": null,
  "quantity": 1,
  "notes": {},
  "charge_at": 1721141400
}
```

**Docs**: [Subscriptions Webhook Events - Razorpay](https://razorpay.com/docs/webhooks/subscriptions/?preferred-country=US)

---

## 4. Trial Cancellation (Before Day 8)

### User Cancels on Day 3
- Call `PATCH /subscriptions/{id}` with `status: cancelled`.
- Subscription immediately moves to `cancelled` state.
- **No charge** on day 8; webhook `subscription.cancelled` fires.
- User receives confirmation email with mandate cancellation link.

### Reconciliation
Monitor webhook events; if no `subscription.charged` event fires by day 9, trial auto-expired without auto-charge.

**Docs**: [Subscriptions States - Razorpay](https://razorpay.com/docs/payments/subscriptions/states/?preferred-country=IN)

---

## 5. Failed Payment on Day 8: Retry & Auto-Cancellation

### Retry Window (T+3 days)
1. **Day 8 (T=0)**: Charge fails → Subscription moves to `pending` state.
2. **Day 9 (T+1)**: Razorpay retries; webhook `subscription.pending` fires.
3. **Day 10 (T+2)**: Second retry.
4. **Day 11 (T+3)**: Final retry.
5. **Day 12**: If all fail → Subscription moves to `halted` state; webhook `subscription.halted` fires.

### Grace Period
No formal "grace period" — subscription is paused (`halted` state) after 3 failed retries. Customer receives email with link to update payment method.

### Customer Recoverage
Razorpay's **Failed Payment Recovery** automatically emails customer with a link to retry/update card. Manual retry available via API: `POST /subscription/{id}/retry`.

**Docs**: [Payment Retries - Razorpay](https://razorpay.com/docs/payments/subscriptions/payment-retries/)

---

## 6. Test Mode: Simulating Trial → Charge → Failure

### Test Cards
- **Success (Visa)**: `4111 1111 1111 1111` (any future expiry, any CVV)
- **Failure (Visa)**: `4000 0000 0000 0002` (e.g., insufficient funds)
- **International Visa**: `4532 0151 8822 0141`

All test cards are sandbox-only; no real money deducted.

### Test Subscription Flow
1. Create plan with `interval: 1`, `period: monthly`.
2. Create subscription with `start_at: future_timestamp` (e.g., 7 days from now).
3. Auth charge (₹1) charged immediately; `subscription.authenticated` webhook fires.
4. **Simulate Charge**: Use Dashboard "Charge this now" button to trigger day-8 charge early.
5. **Simulate Failure**: Use failure card (`4000 0000 0000 0002`) to test retry logic.

Webhook events are delivered to your test endpoint in test mode.

**Docs**: [Test Subscriptions - Razorpay](https://razorpay.com/docs/payments/subscriptions/test/?preferred-country=US) | [Test Card Details - Razorpay](https://razorpay.com/docs/payments/payments/test-card-details/?preferred-country=IN)

---

## 7. Minimal Node.js / TypeScript Integration (Next.js 16 App Router)

### Env Variables
```env
RAZORPAY_KEY_ID=REDACTED_RAZORPAY_KEY_ID
RAZORPAY_KEY_SECRET=<test_secret_here>
RAZORPAY_WEBHOOK_SECRET=<webhook_secret_from_dashboard>
```

### Plan Creation (one-time)
```typescript
// app/api/razorpay/create-plan/route.ts
import { Razorpay } from 'razorpay';

const razorpay = new Razorpay({
  key_id: process.env.RAZORPAY_KEY_ID!,
  key_secret: process.env.RAZORPAY_KEY_SECRET!,
});

export async function POST() {
  const plan = await razorpay.plans.create({
    period: 'monthly',
    interval: 1,
    amount: 159900, // ₹1,599.00 in paise
    currency: 'INR',
    description: 'SocialClaw Launch Tier (7-day trial)',
  });
  return Response.json(plan);
}
```

### Subscription Creation (with 7-day trial)
```typescript
// app/api/razorpay/create-subscription/route.ts
export async function POST(req: Request) {
  const { planId, customerId, trialDays = 7 } = await req.json();
  
  const startAt = Math.floor(Date.now() / 1000) + (trialDays * 86400);
  
  const subscription = await razorpay.subscriptions.create({
    plan_id: planId,
    customer_id: customerId,
    quantity: 1,
    total_count: 12, // annual billing
    start_at: startAt,
    addons: [{ item: { amount: 100 } }], // ₹1 auth charge
  });
  
  return Response.json(subscription);
}
```

### Webhook Verification & Reconciliation
```typescript
// app/api/razorpay/webhook/route.ts
import crypto from 'crypto';

export async function POST(req: Request) {
  const signature = req.headers.get('x-razorpay-signature') || '';
  const body = await req.text();
  
  const hash = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET!)
    .update(body)
    .digest('hex');
  
  if (hash !== signature) {
    return new Response('Invalid signature', { status: 400 });
  }
  
  const event = JSON.parse(body);
  const { id: subscriptionId, status, charge_at } = event.payload.subscription;
  
  // Reconcile with DB
  switch (event.event) {
    case 'subscription.authenticated':
      // Update subscription status to "awaiting_charge"
      break;
    case 'subscription.charged':
      // Mark trial complete, activate full access
      break;
    case 'subscription.pending':
      // Log retry; notify user
      break;
    case 'subscription.halted':
      // Suspend access; send recovery email
      break;
    case 'subscription.cancelled':
      // Mark as cancelled in DB
      break;
  }
  
  return new Response('OK', { status: 200 });
}
```

### Status Reconciliation (Polling)
```typescript
// lib/razorpay.ts
export async function syncSubscriptionStatus(subscriptionId: string) {
  const sub = await razorpay.subscriptions.fetch(subscriptionId);
  
  // Update profiles.subscription_tier based on sub.status
  const tierMap: Record<string, string> = {
    authenticated: 'trial',
    active: 'launch',
    pending: 'suspended',
    halted: 'suspended',
    cancelled: 'free',
  };
  
  const tier = tierMap[sub.status] || 'free';
  
  await db.profiles.update({
    where: { id: userId },
    data: { subscription_tier: tier },
  });
  
  return sub;
}
```

---

## 8. Key Checklist for SocialClaw

- [ ] Store `razorpay_subscription_id` in `subscriptions` table.
- [ ] Create plan via API or Dashboard (one-time).
- [ ] Validate `start_at` is future timestamp (7 days + now).
- [ ] Verify webhook secret is saved in `.env.local`.
- [ ] Test webhook delivery with Razorpay Dashboard webhook tester.
- [ ] Implement idempotent webhook handler (check for duplicate `subscriptionId`).
- [ ] Add email notification on `subscription.halted` (payment failed).
- [ ] Test with failure card (`4000 0000 0000 0002`) in sandbox.
- [ ] Monitor `subscription.pending` to alert user of retry attempts.

---

## References

- [Razorpay Subscriptions API - Create Subscriptions](https://razorpay.com/docs/payments/subscriptions/create/?preferred-country=US)
- [Subscriptions Workflow](https://razorpay.com/docs/payments/subscriptions/workflow/?preferred-country=IN)
- [Subscriptions Webhook Events](https://razorpay.com/docs/webhooks/subscriptions/?preferred-country=US)
- [Subscriptions States](https://razorpay.com/docs/payments/subscriptions/states/?preferred-country=IN)
- [Payment Retries](https://razorpay.com/docs/payments/subscriptions/payment-retries/)
- [Test Subscriptions](https://razorpay.com/docs/payments/subscriptions/test/?preferred-country=US)
- [Test Card Details](https://razorpay.com/docs/payments/payments/test-card-details/?preferred-country=IN)
- [RBI E-Mandate Regulations](https://razorpay.com/blog/rbi-e-mandate-regulations/)
- [UPI Autopay 2026 Guide](https://razorpay.com/blog/master-recurring-payments-upi-autopay-guide)
- [Mandate HQ FAQs](https://razorpay.com/docs/announcements/rbi-card-mandate-guidelines/subscriptions/mandatehq-faqs/)
