# M8-a Progress

**Date:** 2026-04-25  
**Status:** BLOCKED — drift audit complete; rewrite blocked pending 3 planner decisions

## What was done

1. Read PRINCIPLES.md, 20-protocols.md, and the M8-a brief fully.
2. Discovered the brief's migration file paths (`infra/supabase/migrations/001–004`) do not exist. Located two candidate migration sets (see questions.md Q1).
3. Read all 4 candidate baseline CREATE TABLE migrations in `supabase/migrations/20260418*_001-004*.sql`.
4. Read all 4 app-local ALTER migrations in `app/src/lib/migrations/001–004*.sql`.
5. Read `app/src/lib/schema.sql` fully (the authoritative reference).
6. Read migrations 013, 015, 024 to understand downstream chain dependencies.
7. Produced a complete column-by-column drift table for all 4 baselines vs schema.sql (see questions.md Q2).
8. Confirmed that the app's TypeScript API routes already use `platform_username`, `connected_at`, `is_active`, `display_name` — columns that do not exist in the current baselines — meaning `supabase db reset` produces a schema that breaks the app.

## Drift summary (high confidence)

| Baseline | Table | Structural drift found |
|----------|-------|----------------------|
| 001_baseline_schema | profiles | `full_name` vs `display_name`; extra `email`, `updated_at`; missing `onboarding_complete` (but that's for a later migration to add) |
| 002_social_accounts | social_accounts | `account_handle` vs `platform_username`; `status text` vs `is_active boolean`; `metadata jsonb` not in final schema; missing `connected_at` |
| 003_subscriptions | subscriptions | `user_id` FK targets `profiles` not `auth.users`; `status` is text CHECK vs ENUM; `user_id` has UNIQUE constraint not in schema.sql; missing `amount`, `currency`, `billing_cycle`, `razorpay_order_id/payment_id/signature`; extra `razorpay_customer_id`, `razorpay_subscription_id`, `cancelled_at` |
| 004_legacy_subscriptions | profiles | Uses `subscription_tier_legacy` ENUM name vs `subscription_tier`; adds `subscription_renewed_at` orphan column |

## Why blocked

Two decisions required before any rewrite:

1. **Q1 (path):** Which file set is in scope? The brief names non-existent paths.
2. **Q3 (scope):** Option A (end-state) breaks migration 015's data UPDATE and `DROP TYPE` sequence. Option B (surgical) is the safe path. Planner must choose.

Rewriting without planner sign-off on scope would either break the working `supabase db reset` chain (Option A) or introduce drift on items the planner intended to fix (Option B applied incompletely).

## Files written

- `agent-workspace/02-outputs/T-P0-M8-a/questions.md` — full drift table + 3 questions
- `agent-workspace/02-outputs/T-P0-M8-a/progress.md` — this file

## How to run E2E (once unblocked)

```bash
# After migration rewrite:
supabase db reset --no-seed
# Verify no errors in migration output
# Then run the full flow:
./scripts/run-user-flow.sh
```

## Known limitations

- No migration files modified yet — blocked pending planner decisions
- The app will fail at runtime against `supabase db reset` until 001/002 baselines are corrected (column name mismatch: `account_handle` → `platform_username`, `full_name` → `display_name`)

## Contract deviations

None yet.
