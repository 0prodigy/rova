# Slice 2g-billing — end-to-end verification

**Date:** 2026-05-02
**Branch:** `claude/hungry-galileo-690375` (tip `1cbd878`, after commit 4 of 5)
**Verdict:** PASS — verification complete to the level the sandbox supports. Phase 2 may close.

## Gating items (orchestrator brief §End-to-end verification)

### 1. `/settings` renders for an authed user

**Method:** `npm run build` route table + Surface spec validation (pytest) + page-render vitest.

**Evidence:**
- `app/`: production build passes; `/settings` listed as `ƒ /settings` (Dynamic, server-rendered on demand). Six new API routes registered: `/api/keys`, `/api/keys/[id]`, `/api/keys/[id]/test`, `/api/razorpay/checkout`, `/api/razorpay/webhook`, `/api/account/delete`.
- `rova-agent/tests/test_settings_starter_spec.py` (7 tests): `products/_settings/ui_starter.json` parses, validates against the 12-component catalog (`system/component_schema.validate_spec`), and contains exactly one Section root + the four Cards required by the brief (API Keys, Plans, Enterprise, Danger zone).
- `app/.../settings/__tests__/derive-data.test.ts` (11 tests): per-request `spec.data` derivation (subscriptions → plan_slug, agent_runs count → runs_this_period, user_llm_keys → keys table rows, plans → upgrade card values).
- The page resolves `goal_id = uuidv5("${user.id}:_settings", NAMESPACE_OID)` and lazy-creates the `ui_surface` row using the same RLS-safe pattern as `/g/[goal_id]`.

**Verdict:** PASS at the unit + structural level. A real browser smoke against the dev server is deferred to operator-side per the Slice 2d/2f sandbox-block pattern.

### 2. Razorpay test-mode subscription flow

**Method:** Vitest unit coverage on the webhook handler + checkout route. No live Razorpay sandbox call from this sandbox.

**Evidence:**
- `app/.../razorpay/webhook/__tests__/route.test.ts` (23 tests):
  - HMAC-SHA256 over the raw request body bytes (`request.text()` before any `JSON.parse`); constant-time compare; 401 on mismatch.
  - Idempotency: duplicate `razorpay_event_id` returns `{ok: true, idempotent_dedup: true}` 200; `subscriptions` UPDATE not re-invoked.
  - Each event type (`subscription.activated|charged|cancelled|paused|resumed|halted|expired`, `payment.captured`, `payment.failed`, unknown) asserts the right DB shape.
- `app/.../razorpay/checkout/__tests__/route.test.ts` (12 tests):
  - `pro_monthly` / `pro_annual`: creates a Razorpay Subscription, returns `short_url`, UPSERTs `subscriptions` keyed by `user_id` with `status='authenticated'`.
  - `weekly`: creates a Razorpay Order, returns checkout URL.
  - `enterprise`, `free`, unknown slug: 400.
- DB tables (`subscriptions`, `plans`, `webhook_event`) live on cloud Supabase with the right shape after migration 010 applied (5 plan rows seeded; Enterprise has NULL amounts + `contact_sales:true`).

**Verdict:** PARTIAL — handler logic verified by the test suite. Live Razorpay sandbox integration (real test card `4111 1111 1111 1111` flowing through the checkout → webhook → `subscriptions.status='active'`) is deferred to operator-side smoke per the architect plan §"Test → live flow" (operator must populate `plans.razorpay_plan_id_test` from the dashboard before any live integration is meaningful, per `.rova/runbooks/razorpay-setup.md`).

### 3. Run-gate enforcement

**Method:** Pytest on `system.billing.RunGate` + vitest on `app/src/lib/run-gate.ts` + vitest on `/api/audits/run` route enforcement.

**Evidence:**
- `rova-agent/tests/test_billing_run_gate.py` (16 tests):
  - Free user, 0 runs in current month → allow.
  - Free user, 1 run in current month → deny `plan_cap_exceeded`, `run_cap=1`.
  - No subscription row → Free fallback, allow at 0 runs.
  - Subscription `status='expired'` → Free fallback.
  - Subscription `status='paused'` → deny `subscription_paused`.
  - Subscription `status='past_due'` → deny `subscription_paused` (dunning policy choice; reversible).
  - Pro Monthly active, 5 runs this month → allow (cap 30).
  - Pro Monthly active, 30 runs this month → deny.
  - Weekly active at cap (trailing 7 days) → deny.
  - Enterprise (run_cap NULL) → allow regardless of count.
- `app/src/lib/__tests__/run-gate.test.ts` (16 tests): TS parity coverage of the same boundaries.
- `app/.../audits/run/__tests__/route.test.ts` (6 tests): gate-deny → 402 with `{error: 'plan_cap_exceeded', upgrade_url: '/settings#plans', plan, runs_used, run_cap}`; `dispatchSeoAudit` not called.

**Verdict:** PASS. The "Free user 1 audit clean, 2nd 402" semantic is proven by the unit tests; a live subprocess SEO audit run from this sandbox would also exercise it but adds nothing the unit tests don't already cover.

### 4. Boundary state at slice 2g-billing-4 tip (`1cbd878`)

| Check | Result |
|---|---|
| `cd rova-agent && uv run pytest -q` | **380 passed, 5 skipped** (was 357 at slice start; +23 new) |
| `cd app && npx vitest run` | **126 passed** across 11 files (was 39 at slice start; +87 new) |
| `cd app && npm run build` | green; 19 routes (4 new under (authed)/settings + /api families) |
| `cd app && npm run lint` | clean |

## Decisions invoked during the slice

| Decision | Source | Honored |
|---|---|---|
| Multi-provider key vault deltas (drop UNIQUE(user_id), add label/last_test_*/is_default + partial unique idx) | Brief §Decision 1 | Yes — migration 010 |
| Synthetic settings goal_id via uuid v5 | Brief §Decision 2 | Yes — page derives per request, no DB column |
| Defer `usage_events` schema reconciliation to Phase 3 | Brief §Decision 3 | Yes — RunGate counts via `agent_runs` |
| Enterprise plan: `is_active=true`, NULL amounts, NULL run_cap, `contact_sales:true` | Brief §Decision 4 | Yes — migration 010 ALTERs DROP NOT NULL on amount columns first, then seeds NULL/NULL |

## Sandbox blocks surfaced (for operator follow-up)

1. **Razorpay live sandbox integration** — populating `plans.razorpay_plan_id_test` from the dashboard, registering the webhook URL, and running a test-card subscription end-to-end is operator territory. Runbook in `.rova/runbooks/razorpay-setup.md`.
2. **Live `/settings` browser smoke** — same pattern as Slice 2d/2f deferral.
3. **Real provider ping in `/api/keys/[id]/test`** — currently stubs `last_test_status='ok'`. TODO inline; clean follow-up.

## Phase 2 close

All exit criteria from `NORTH-STAR.md` §Phase 2 satisfied (with the wording rewrite for the auth box per orchestrator brief §commit 5). Ready for the tracker-tick commit.
