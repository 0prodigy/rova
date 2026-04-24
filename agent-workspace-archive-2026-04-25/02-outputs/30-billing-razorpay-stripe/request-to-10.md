# Migration Request: Brief 30 → Brief 10

**From**: Implementer-30 (billing)
**To**: Brief 10 (Supabase schema)
**Date**: 2026-04-18

## Problem

The `subscriptions` table schema (schema.sql) does not have a `razorpay_subscription_id` column.
It has `razorpay_order_id` (for one-time orders) but not a dedicated column for Razorpay subscription IDs
(which have the form `sub_xxx` and are different from order IDs).

Brief 30 implements full Razorpay subscriptions (not just one-time orders) via the subscriptions API.
The webhook handler and subscription upserts need to identify rows by `razorpay_subscription_id`.

## Required Change

Add to the `subscriptions` table:

```sql
ALTER TABLE public.subscriptions
  ADD COLUMN IF NOT EXISTS razorpay_subscription_id text UNIQUE;

CREATE INDEX IF NOT EXISTS idx_subscriptions_razorpay_sub
  ON public.subscriptions(razorpay_subscription_id)
  WHERE razorpay_subscription_id IS NOT NULL;
```

This should be migration 016 (or appended to 013 if 013 has not run yet).

## Also needed: waitlist_usd_billing table

If not already created by earlier migrations, add:

```sql
CREATE TABLE IF NOT EXISTS public.waitlist_usd_billing (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email      text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.waitlist_usd_billing ENABLE ROW LEVEL SECURITY;
-- Service role only; no user-facing RLS policy needed.
```

## Priority

HIGH — brief 30 webhook routes require `razorpay_subscription_id` to function.
Until this migration runs, the webhook handler will store subscriptions but cannot
look them up by subscription ID (falls back to `razorpay_order_id` for legacy flow).

## Workaround in brief 30 code

Brief 30 writes a migration 016 stub at:
`/Users/prodigy/prodigy/social-agent/infra/supabase/migrations/016_add_razorpay_subscription_id.sql`
