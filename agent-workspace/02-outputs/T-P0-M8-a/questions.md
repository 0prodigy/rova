# M8-a: Planner Questions — Migration Audit

**Date:** 2026-04-25  
**Agent:** rova-implementer (Sonnet 4.6)  
**Status:** BLOCKED — awaiting planner decisions on 3 questions before touching migration files

---

## Q1: Path Mismatch — Which migration files does the brief intend?

The brief says `infra/supabase/migrations/001–004.sql`. Those paths do not exist.

Two sets of 001–004 files exist in the repo:

| Set | Paths | Content |
|-----|-------|---------|
| A (pre-CLI, app-local) | `app/src/lib/migrations/001_add_insights_columns.sql` through `004_add_zernio_api_key.sql` | ALTER TABLE additions (insights columns, enum extensions, zernio_api_key) — incremental ADD COLUMN only |
| B (Supabase CLI format) | `supabase/migrations/20260418110000_001_baseline_schema.sql` through `20260418110300_004_legacy_subscriptions.sql` | CREATE TABLE baselines for profiles, social_accounts, subscriptions, goals |

The schema.sql header lists Set A files (`app/src/lib/migrations/001–004`) as part of the run order. Set B is what `supabase db reset --no-seed` actually runs (the M7-1 PASS row). The brief's concern ("M1–M7 created migrations from FK error messages, not from schema.sql") matches Set B — those are the CREATE TABLE baselines.

**Additional evidence — filename inconsistency:** The brief's filename list does not match either set cleanly:

| Brief filename | Exists in Set A? | Exists in Set B? |
|----------------|-----------------|-----------------|
| `001_initial_profiles.sql` | No | No — Set B's 001 is `20260418110000_001_baseline_schema.sql` |
| `002_social_accounts.sql` | No | Yes — `20260418110100_002_social_accounts.sql` |
| `003_subscriptions.sql` | Yes — `app/src/lib/migrations/003_subscriptions.sql` | Yes — `20260418110200_003_subscriptions.sql` (different content) |
| `004_add_zernio_api_key.sql` | Yes — `app/src/lib/migrations/004_add_zernio_api_key.sql` | No — Set B's 004 is `004_legacy_subscriptions.sql` (completely different content) |

This means the brief author did not look at the actual filesystem when writing the filename list. The planner must confirm which files are in scope.

**Question for planner:** Confirm that Set B (`supabase/migrations/20260418*_001-004*`) is the target of this audit, and confirm whether the `app/src/lib/migrations/003` and `004` files (Set A) should also be audited.

---

## Q2: Full Drift Table — Baseline vs schema.sql

Assuming Set B is the target, here is the complete column-by-column drift found:

### Baseline 001 — profiles (20260418110000_001_baseline_schema.sql)

| Column | In baseline 001 | In schema.sql | Drift? |
|--------|----------------|---------------|--------|
| id | uuid PK REFERENCES auth.users CASCADE | uuid PK REFERENCES auth.users CASCADE | No |
| email | text UNIQUE | **NOT IN schema.sql** | YES — extra column |
| full_name | text | **NOT IN schema.sql** | YES — renamed to display_name in schema.sql |
| display_name | **MISSING** | text | YES — missing (added by which migration?) |
| avatar_url | text | text | No |
| onboarding_complete | **MISSING** | boolean NOT NULL DEFAULT false | YES — missing |
| subscription_tier | **MISSING** | subscription_tier (nullable) | YES — added by migration 004 + redesigned by 015 |
| trial_eligible | **MISSING** | boolean NOT NULL DEFAULT false | YES — added by migration 013 |
| brand_voice | **MISSING** | jsonb | YES — added by migration 013 |
| goal_params | **MISSING** | jsonb | YES — added by migration 013 |
| auto_approve | **MISSING** | jsonb NOT NULL DEFAULT '{}' | YES — added by migration 013 |
| preferred_currency | **MISSING** | text CHECK (IN ('INR','USD')) | YES — added by migration 013 |
| created_at | timestamptz NOT NULL DEFAULT now() | timestamptz NOT NULL DEFAULT now() | No |
| updated_at | timestamptz NOT NULL DEFAULT now() | **NOT IN schema.sql** | YES — extra column |

**Critical note:** Columns missing from baseline 001 but in schema.sql were ALL added by later migrations (013, 015). This is expected chain behavior — not drift that needs fixing in baseline 001. Rewriting baseline 001 to include these columns would break migrations 013 and 015 (ADD COLUMN IF NOT EXISTS would silently pass, but the data migration in 015 would fail on non-null subscription_tier_legacy values that don't exist).

**True drift (structural problems vs. schema.sql):**
- `email` column: in baseline 001 only, not in schema.sql final state (no later migration drops it — potential orphan column)
- `full_name` vs `display_name`: baseline has `full_name`, schema.sql has `display_name` — if no migration renames this, there's a genuine column-name divergence
- `updated_at`: in baseline 001 only; not in schema.sql final state

**Question for planner:** Are `email`, `full_name`, and `updated_at` on profiles orphaned columns (should be dropped by a new migration), or does a migration outside the 001–004 range rename/drop them?

### Baseline 002 — social_accounts (20260418110100_002_social_accounts.sql)

| Column | In baseline 002 | In schema.sql | Drift? |
|--------|----------------|---------------|--------|
| id | uuid PK DEFAULT gen_random_uuid() | uuid PK DEFAULT gen_random_uuid() | No |
| user_id | uuid NOT NULL REFERENCES profiles(id) CASCADE | uuid NOT NULL REFERENCES profiles(id) CASCADE | No |
| platform | platform_type NOT NULL | platform_type NOT NULL | No |
| account_handle | text NOT NULL | **NOT IN schema.sql** | YES — renamed to platform_username |
| platform_username | **MISSING** | text NOT NULL | YES — renamed from account_handle |
| access_token | text (nullable) | text NOT NULL | YES — nullability difference |
| refresh_token | text | text | No |
| token_expires_at | timestamptz | timestamptz | No |
| metadata | jsonb NOT NULL DEFAULT '{}' | **NOT IN schema.sql** | YES — renamed/replaced by insights_data + provider_overrides |
| status | text CHECK (active/revoked/expired) | **NOT IN schema.sql** | YES — replaced by is_active boolean |
| is_active | **MISSING** | boolean NOT NULL DEFAULT true | YES |
| connected_at | **MISSING** | timestamptz NOT NULL DEFAULT now() | YES — missing (no migration adds it) |
| insights_data | **MISSING** | jsonb | YES — added by app/src/lib/migrations/001 |
| insights_fetched_at | **MISSING** | timestamptz | YES — added by app/src/lib/migrations/001 |
| insights_status | **MISSING** | text DEFAULT 'pending' | YES — added by app/src/lib/migrations/001 |
| platform_account_id | **MISSING** | text | YES — added by migration 012 |
| platform_user_id | **MISSING** | text | YES — added by migration 012 |
| provider_overrides | **MISSING** | jsonb NOT NULL DEFAULT '{}' | YES — added by migration 012 |
| created_at | timestamptz NOT NULL DEFAULT now() | **NOT IN schema.sql** | YES — extra column |
| updated_at | timestamptz NOT NULL DEFAULT now() | **NOT IN schema.sql** | YES — extra column |
| UNIQUE (user_id, platform) | YES | **NOT IN schema.sql** | YES — extra constraint |

**Critical structural divergence:** `account_handle` (baseline) vs `platform_username` (schema.sql). If no later migration renames this column, every query in the app using `platform_username` will fail against this baseline. Similarly `status` (text, 3-value check) vs `is_active` (boolean) — these are semantically different column shapes.

### Baseline 003 — subscriptions (20260418110200_003_subscriptions.sql)

| Column | In baseline 003 | In schema.sql | Drift? |
|--------|----------------|---------------|--------|
| id | uuid PK DEFAULT gen_random_uuid() | uuid DEFAULT gen_random_uuid() PRIMARY KEY | No (equivalent) |
| user_id | uuid NOT NULL UNIQUE REFERENCES profiles(id) CASCADE | uuid REFERENCES auth.users(id) CASCADE NOT NULL | YES — two differences: (1) UNIQUE constraint in baseline not in schema.sql; (2) FK references profiles(id) vs auth.users(id) |
| tier | subscription_tier NOT NULL DEFAULT 'free' | subscription_tier (nullable) | YES — NOT NULL + DEFAULT 'free' in baseline; nullable with no default in schema.sql (after migration 015) |
| billing_provider | billing_provider NOT NULL DEFAULT 'razorpay' | billing_provider NOT NULL DEFAULT 'razorpay' | No (added by 013; duplicate in baseline 003) |
| razorpay_customer_id | text | **NOT IN schema.sql** | YES — extra column not in final schema |
| razorpay_subscription_id | text | **NOT IN schema.sql** | YES — extra column (replaced by razorpay_order_id / razorpay_payment_id / razorpay_signature) |
| razorpay_order_id | **MISSING** | text | YES — missing |
| razorpay_payment_id | **MISSING** | text | YES — missing |
| razorpay_signature | **MISSING** | text | YES — missing |
| stripe_customer_id | text | text | No |
| stripe_subscription_id | text | text | No |
| amount | **MISSING** | integer NOT NULL DEFAULT 0 | YES — missing |
| currency | **MISSING** | text NOT NULL DEFAULT 'INR' | YES — missing |
| amount_usd | numeric(10,2) | numeric(10,2) | No |
| trial_eligible | boolean NOT NULL DEFAULT false | boolean NOT NULL DEFAULT false | No (added by 013; duplicate in baseline 003) |
| trial_ends_at | timestamptz | timestamptz | No |
| billing_region | text | text | No |
| status | text CHECK (active/past_due/suspended/cancelled) | subscription_status (ENUM type) NOT NULL DEFAULT 'active' | YES — type mismatch: text check vs enum; also enum values differ (no 'past_due','suspended' in schema.sql) |
| billing_cycle | **MISSING** | text CHECK (monthly/yearly) | YES — missing |
| current_period_start | timestamptz DEFAULT now() | timestamptz DEFAULT now() | No |
| current_period_end | timestamptz | timestamptz | No |
| created_at | timestamptz NOT NULL DEFAULT now() | timestamptz DEFAULT now() | Minor — NOT NULL difference |
| updated_at | timestamptz NOT NULL DEFAULT now() | timestamptz DEFAULT now() | Minor — NOT NULL difference |
| cancelled_at | timestamptz | **NOT IN schema.sql** | YES — extra column |

**Critical:** `user_id` FK target mismatch (profiles vs auth.users). `status` column type is text CHECK in baseline vs ENUM in schema.sql — these create incompatible type constraints at runtime.

### Baseline 004 — legacy subscriptions (20260418110300_004_legacy_subscriptions.sql)

| Item | In baseline 004 | In schema.sql / later migrations | Drift? |
|------|----------------|----------------------------------|--------|
| subscription_tier_legacy ENUM | Created with ('free','starter','pro','business') | NOT in schema.sql; migration 015 creates subscription_tier_new then renames to subscription_tier | YES — the _legacy enum name conflicts with migration 015's approach which expects subscription_tier (not subscription_tier_legacy) to exist on profiles before doing the drop/rename |
| profiles.subscription_tier | ADD COLUMN IF NOT EXISTS subscription_tier subscription_tier_legacy NOT NULL DEFAULT 'free' | Migration 015 expects: DROP COLUMN subscription_tier (OLD enum), then rename subscription_tier_new | **CHAIN COLLISION**: migration 015 does `DROP TYPE subscription_tier` — but baseline 004 creates `subscription_tier_legacy`, not `subscription_tier`. So 015's DROP TYPE will fail with "type subscription_tier does not exist" unless some migration in between creates a `subscription_tier` (not `_legacy`) type |
| profiles.subscription_renewed_at | Added as DEPRECATED | NOT in schema.sql | YES — orphan column, no DROP migration found |

**Chain collision detail:** Migration 003 creates `subscription_tier` ENUM with ('free','starter','pro','business'). Migration 004 creates `subscription_tier_legacy` ENUM with the same values and adds `subscription_tier subscription_tier_legacy` to profiles. Migration 015 then tries to `DROP TYPE subscription_tier` — which exists from migration 003 but NOT from the profiles column (which uses `_legacy`). Then migration 015 does `ALTER TABLE profiles DROP COLUMN subscription_tier` — but the column type is `subscription_tier_legacy`, not `subscription_tier`. This should work (it just drops the column regardless of type name), but the `DROP TYPE subscription_tier` earlier could fail if subscription_tier type still has dependents in the subscriptions table (migration 003 sets subscriptions.tier as subscription_tier type). This is a genuine fragility.

---

## Q3: Intended Reconciliation Scope

Two possible interpretations of "match schema.sql exactly":

**Option A — End-state rewrite:** Rewrite baselines so they alone produce the final schema.sql structure. Later migrations (013, 015, 024) would need to be rewritten as no-ops or deleted. This breaks M7-1 (PASS row in done.md — `supabase db reset --no-seed` applies the full chain).

**Option B — Drift-only surgical fix:** Only fix columns that exist in BOTH the baseline and schema.sql but have different types/constraints/names. Do not add columns that later migrations are responsible for adding. Do not remove columns that later migrations are responsible for dropping.

Option A will break `supabase db reset` (the chain is designed to be cumulative). Option B is safe and produces a working chain.

**Additional chain-collision evidence for Option A:** Migration 015 does a data migration `UPDATE profiles SET subscription_tier_new = CASE subscription_tier::text WHEN 'starter' THEN 'launch'...`. If Option A is chosen and baselines produce the final state where `subscription_tier` is already `('launch','growth','scale')`, migration 015's UPDATE will attempt to map FROM the old values (`starter`, `pro`, `business`) which no longer exist in the type — this UPDATE is a no-op but more critically, `DROP TYPE subscription_tier` in migration 015 would fail because the column still depends on it. Option A cannot work without simultaneously rewriting migrations 013 and 015.

**Question for planner:** Which option is intended? If Option B, the surgical fixes for baselines 001–004 are:
- 001: Rename `full_name` → `display_name`; drop `email`, `updated_at` if no later migration handles these (or add a new migration 004b to do so)
- 002: Rename `account_handle` → `platform_username`; change `access_token` from nullable to NOT NULL; replace `status text` + `metadata jsonb` with `is_active boolean`, `connected_at timestamptz`, keeping ADD COLUMN IFs for later-migration columns
- 003: Fix `user_id` FK to reference `auth.users(id)`; remove UNIQUE constraint; fix `status` from text CHECK to subscription_status ENUM; add missing `amount`, `currency`, `billing_cycle`, `razorpay_order_id/payment_id/signature` columns
- 004: Rename enum from `subscription_tier_legacy` to `subscription_tier` and update the ADD COLUMN to match; add a note explaining migration 015 dependency; drop `subscription_renewed_at` or add it to migration 024 (zernio_rip) drop list

---

## Summary

| Issue | Risk Level | Needs Planner Decision |
|-------|-----------|----------------------|
| Path mismatch (`infra/` vs `supabase/`) | Clarification needed | Q1 |
| profiles: full_name vs display_name, orphan email + updated_at | HIGH — breaks app queries | Q2 + Q3 |
| social_accounts: account_handle vs platform_username, status vs is_active | HIGH — breaks app queries | Q3 |
| subscriptions: user_id FK target, status type, missing Razorpay columns | HIGH — breaks billing | Q3 |
| baseline 004: subscription_tier_legacy vs subscription_tier chain collision | MEDIUM — may cause migration 015 to fail | Q3 |
| Option A vs Option B reconciliation scope | CRITICAL — Option A breaks M7-1 PASS | Q3 |

**Implementer recommendation:** Option B (surgical drift-only fix) is the only safe path that preserves the working migration chain and the M7-1 PASS criterion.
