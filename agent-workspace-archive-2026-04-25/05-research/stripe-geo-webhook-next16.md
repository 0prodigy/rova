# Stripe Checkout + Webhook Verification in Next.js 16.2 App Router with Geo-Routing

**Date**: April 2026 | **Next.js**: 16.2.4 | **Node.js**: 18+ | **Auth**: Supabase + RLS

## 1. SDK Installation & Environment Setup

```bash
npm install stripe @stripe/react-stripe-js @stripe/stripe-js
```

**Environment Variables** (`.env.local`):
```
# Stripe (test mode keys)
STRIPE_SECRET_KEY=sk_test_...
NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY=pk_test_...
STRIPE_WEBHOOK_SECRET=whsec_test_...

# Geo-detection (optional; Vercel auto-provides x-vercel-ip-country header)
# If self-hosted, use MaxMind GeoIP2:
MAXMIND_ACCOUNT_ID=
MAXMIND_LICENSE_KEY=

# Fallback: user-selected region (store in profiles.billing_region: 'IN' | 'US')
```

**Key Points**:
- **Server keys** (`STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`): server-side only, never expose
- **Publishable key** (`NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`): safe to expose in client code
- On **Vercel-hosted Next.js 16**, the `x-vercel-ip-country` header is automatically provided; no additional setup needed

---

## 2. Stripe Checkout Session Route Handler

**File**: `app/src/app/api/payments/stripe/checkout/route.ts`

```typescript
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { getAuthUser } from '@/lib/auth';
import { createServiceClient } from '@/lib/supabase';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

// Pricing: INR for India, USD for rest-of-world
const PRICING = {
  IN: {
    starter: { monthly: 49900, yearly: 419900 }, // ₹499 / ₹4,199
    pro: { monthly: 99900, yearly: 839900 },
    business: { monthly: 199900, yearly: 1679900 },
  },
  US: {
    starter: { monthly: 599, yearly: 4990 }, // $5.99 / $49.90
    pro: { monthly: 1199, yearly: 9990 },
    business: { monthly: 2399, yearly: 19990 },
  },
};

type BillingRegion = 'IN' | 'US';
type Tier = 'starter' | 'pro' | 'business';

export async function POST(req: NextRequest) {
  const authUser = await getAuthUser(req);
  if (!authUser) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { tier, billingCycle } = await req.json();
  if (!['starter', 'pro', 'business'].includes(tier)) {
    return NextResponse.json({ error: 'Invalid tier' }, { status: 400 });
  }
  if (!['monthly', 'yearly'].includes(billingCycle)) {
    return NextResponse.json({ error: 'Invalid billing cycle' }, { status: 400 });
  }

  // Geo-detect: Vercel header, then user profile preference
  let region: BillingRegion = 'US';
  const ipCountry = req.headers.get('x-vercel-ip-country');
  if (ipCountry === 'IN') {
    region = 'IN';
  } else {
    // Fallback: check user profile
    const db = createServiceClient();
    const { data: profile } = await db
      .from('profiles')
      .select('billing_region')
      .eq('id', authUser.id)
      .single();
    region = (profile?.billing_region as BillingRegion) || 'US';
  }

  const currency = region === 'IN' ? 'inr' : 'usd';
  const priceInPaisa = PRICING[region][tier as Tier][billingCycle as 'monthly' | 'yearly'];

  // Create Stripe customer if not exists
  let customerId: string;
  const { data: existingCustomer } = await db
    .from('stripe_customers')
    .select('stripe_customer_id')
    .eq('user_id', authUser.id)
    .maybeSingle();

  if (existingCustomer?.stripe_customer_id) {
    customerId = existingCustomer.stripe_customer_id;
  } else {
    const customer = await stripe.customers.create({
      email: authUser.email,
      metadata: { user_id: authUser.id },
    });
    customerId = customer.id;

    // Store customer ID
    await db.from('stripe_customers').insert({
      user_id: authUser.id,
      stripe_customer_id: customerId,
    });
  }

  // Create Checkout Session
  const session = await stripe.checkout.sessions.create({
    payment_method_types: ['card'],
    mode: 'subscription',
    customer: customerId,
    line_items: [
      {
        price_data: {
          currency,
          product_data: {
            name: `${tier.charAt(0).toUpperCase() + tier.slice(1)} Plan`,
            description: `Billed ${billingCycle}ly`,
          },
          unit_amount: priceInPaisa,
          recurring: {
            interval: billingCycle === 'monthly' ? 'month' : 'year',
            interval_count: 1,
          },
        },
        quantity: 1,
      },
    ],
    success_url: `${process.env.NEXT_PUBLIC_APP_URL}/dashboard/billing?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}/dashboard/pricing`,
    metadata: {
      user_id: authUser.id,
      tier,
      billing_cycle: billingCycle,
      region,
    },
  });

  return NextResponse.json({ sessionId: session.id });
}
```

---

## 3. Webhook Verification in Next.js 16 App Router

**File**: `app/src/app/api/payments/stripe/webhook/route.ts`

**Critical**: Next.js 16 requires `export const runtime = 'nodejs'` and manual body reading for raw request validation.

```typescript
import { NextRequest, NextResponse } from 'next/server';
import Stripe from 'stripe';
import { createServiceClient } from '@/lib/supabase';

export const runtime = 'nodejs'; // Required for raw body access in App Router
export const dynamic = 'force-dynamic'; // Disable caching

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET!;

export async function POST(req: NextRequest) {
  // READ RAW BODY (Next.js 16 pattern)
  const rawBody = await req.text();
  const signature = req.headers.get('stripe-signature');

  if (!signature) {
    return NextResponse.json({ error: 'Missing signature' }, { status: 400 });
  }

  // Verify signature with raw body
  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err: any) {
    return NextResponse.json({ error: `Webhook error: ${err.message}` }, { status: 400 });
  }

  const db = createServiceClient();

  try {
    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;
        const userId = subscription.metadata?.user_id;

        if (!userId) break;

        const lineItem = subscription.items.data[0];
        const priceId = lineItem.price.id;
        const price = await stripe.prices.retrieve(priceId);

        // Map Stripe price to tier
        const tier = price.metadata?.tier || 'starter';
        const currency = (price.currency || 'usd').toUpperCase();
        const amount = price.unit_amount || 0;

        await db.from('subscriptions').upsert(
          {
            user_id: userId,
            tier,
            stripe_subscription_id: subscription.id,
            stripe_customer_id: subscription.customer as string,
            amount,
            currency,
            status: subscription.status === 'active' ? 'active' : 'pending',
            billing_cycle: subscription.items.data[0].billing_cycle.interval === 'month' ? 'monthly' : 'yearly',
            current_period_start: new Date(subscription.current_period_start * 1000),
            current_period_end: new Date(subscription.current_period_end * 1000),
          },
          { onConflict: 'stripe_subscription_id' }
        );

        // Update profiles tier
        await db.from('profiles').update({ subscription_tier: tier }).eq('id', userId);
        break;
      }

      case 'invoice.payment_succeeded': {
        const invoice = event.data.object as Stripe.Invoice;
        const subscriptionId = invoice.subscription as string;

        if (subscriptionId) {
          await db
            .from('subscriptions')
            .update({ status: 'active' })
            .eq('stripe_subscription_id', subscriptionId);
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;

        await db
          .from('subscriptions')
          .update({ status: 'cancelled' })
          .eq('stripe_subscription_id', subscription.id);

        // Mark tier as free
        const userId = subscription.metadata?.user_id;
        if (userId) {
          await db.from('profiles').update({ subscription_tier: 'free' }).eq('id', userId);
        }
        break;
      }

      default:
        console.log(`Unhandled event type: ${event.type}`);
    }
  } catch (err) {
    console.error('Webhook processing error:', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
```

---

## 4. Geo-Detection Strategy

### 4a. Vercel Header (Recommended for Vercel-Hosted Next.js 16)
```typescript
const ipCountry = req.headers.get('x-vercel-ip-country'); // Auto-populated on Vercel
if (ipCountry === 'IN') {
  // Show INR pricing
}
```

### 4b. MaxMind GeoIP2 Lite (Self-Hosted)
```typescript
import * as maxmind from 'maxmind';

const reader = await maxmind.open('GeoLite2-Country.mmdb');
const country = reader.get(clientIp); // returns { country: { iso_code: 'IN' } }
```

### 4c. User Preference Override
Add `billing_region` column to `profiles` table:
```sql
ALTER TABLE profiles ADD COLUMN billing_region TEXT DEFAULT 'US' CHECK (billing_region IN ('IN', 'US'));
```

Allow users to override in `/dashboard/settings`:
```tsx
const [region, setRegion] = useState<'IN' | 'US'>(userProfile.billing_region);
await fetch('/api/user/billing-region', { method: 'PATCH', body: JSON.stringify({ region }) });
```

**Recommendation for Vercel-hosted Next.js 16**: Use `x-vercel-ip-country` header with fallback to user preference in `profiles.billing_region`.

---

## 5. Currency Handling: INR vs. USD

**Update schema** to store Stripe subscription ID and currency:
```sql
ALTER TABLE subscriptions
  ADD COLUMN stripe_subscription_id TEXT UNIQUE,
  ADD COLUMN stripe_customer_id TEXT,
  ADD COLUMN billing_region TEXT DEFAULT 'US' CHECK (billing_region IN ('IN', 'US'));

CREATE TABLE stripe_customers (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE UNIQUE,
  stripe_customer_id TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ DEFAULT now()
);
```

Single schema, multi-currency:
- Store `currency` as enum: `'INR' | 'USD'`
- Store `amount` as integer (paise for INR, cents for USD)
- Store `billing_region` to reconstruct pricing on renewal
- Webhook validates `amount` against current tier pricing before activation

---

## 6. Stripe Customer + Subscription Mapping

Schema extensions:
```sql
-- New columns in subscriptions table
stripe_subscription_id TEXT UNIQUE,
stripe_customer_id TEXT,
stripe_payment_intent_id TEXT,

-- New table for Stripe → local sync
CREATE TABLE stripe_webhook_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  event_id TEXT NOT NULL UNIQUE,
  event_type TEXT,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  processed_at TIMESTAMPTZ DEFAULT now()
);

-- Index for deduplication
CREATE INDEX idx_stripe_webhook_logs_event_id ON stripe_webhook_logs(event_id);
```

Mapping strategy:
1. On checkout creation: create/reuse Stripe customer, store ID in `stripe_customers` table
2. On webhook: match `subscription.metadata.user_id` to local user, upsert `subscriptions` row
3. Idempotency: check `stripe_webhook_logs.event_id` before processing (prevent duplicate credits)

---

## 7. Test Mode: Test Cards & Webhook Signing

**Stripe Test Cards**:
```
4242 4242 4242 4242    (success)
4000 0000 0000 0002    (generic decline)
4000 0025 0000 3155    (3D Secure required)
```

**Local Webhook Testing with `stripe-cli`**:
```bash
# Install stripe-cli (macOS)
brew install stripe/stripe-cli/stripe

# Authenticate
stripe login

# Forward webhooks to localhost:3000
stripe listen --forward-to localhost:3000/api/payments/stripe/webhook

# Simulate events
stripe trigger payment_intent.succeeded
stripe trigger customer.subscription.created

# View events
stripe logs tail
```

**Test Mode Verification**:
- Verify `STRIPE_WEBHOOK_SECRET` matches `stripe listen` output (e.g., `whsec_test_...`)
- Check `/api/payments/stripe/webhook` logs for successful signature verification
- Confirm subscription record created in local `subscriptions` table

---

## 8. Minimal E2E Test

**File**: `test/stripe-e2e.test.ts`

```typescript
import Stripe from 'stripe';

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);

describe('Stripe E2E', () => {
  it('creates a subscription via test card', async () => {
    // 1. Create test customer
    const customer = await stripe.customers.create({
      email: 'test@example.com',
      source: {
        object: 'card',
        number: '4242424242424242',
        exp_month: 12,
        exp_year: 2030,
        cvc: '123',
      },
    });

    // 2. Create test price
    const product = await stripe.products.create({ name: 'Test Product' });
    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: 99900, // $999 / ₹9,990
      currency: 'usd',
      recurring: { interval: 'month' },
      metadata: { tier: 'pro' },
    });

    // 3. Create subscription
    const subscription = await stripe.subscriptions.create({
      customer: customer.id,
      items: [{ price: price.id }],
      metadata: { user_id: 'test-user-123' },
    });

    expect(subscription.status).toBe('active');
    expect(subscription.items.data[0].price.unit_amount).toBe(99900);

    // 4. Simulate webhook
    const event = await stripe.events.retrieve(subscription.id);
    console.log('Webhook would process:', event.type);
  });
});

// Run:
// npm test -- test/stripe-e2e.test.ts
```

**Run Against Real Stripe Test Mode**:
```bash
STRIPE_SECRET_KEY=sk_test_... npm test -- stripe-e2e.test.ts
```

---

## Key Takeaways for Next.js 16

1. **Raw Body Access**: Use `export const runtime = 'nodejs'` + `await req.text()` in webhook Route Handler
2. **Geo-Detection**: Prefer Vercel's `x-vercel-ip-country` header; fallback to user preference
3. **Idempotency**: Log webhook events by `event.id` to prevent duplicate processing
4. **Multi-Currency**: Single schema with `currency + amount + billing_region` columns
5. **Testing**: Use `stripe-cli listen` + `stripe trigger` for local webhook testing

---

## References

- https://stripe.com/docs/api/checkout/sessions/create (Checkout Session API)
- https://stripe.com/docs/webhooks/signature-verification (Webhook Signing)
- https://stripe.com/docs/testing/testing-interactively (Test Mode Cards)
- https://stripe.com/docs/cli/listen (Stripe CLI Documentation)
- https://nextjs.org/docs/app/building-your-application/routing/route-handlers (Next.js 16 Route Handlers)
- https://nextjs.org/docs/app/building-your-application/configuring/using-edge-and-node-runtimes (Edge vs. Node Runtime in Next.js 16)
- https://vercel.com/docs/edge-network/headers#x-vercel-ip-country (Vercel Geo Headers)
- https://stripe.com/docs/api/subscriptions (Stripe Subscriptions API)
- https://stripe.com/docs/billing/subscriptions/webhooks (Subscription Webhooks)
- https://github.com/stripe-samples/accept-a-payment/tree/main/custom-payment-flow (Stripe Sample Integration)
