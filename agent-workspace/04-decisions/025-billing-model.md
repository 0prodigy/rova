# ADR-025 — Billing model (v1 shape)

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Depends on:** ADR-024 (gateway meters every call), prior ADR-008 (Razorpay+Stripe dual gateway, still valid).

## Context
User asked for subscription + PAYG + BYOK + margin on platform-key usage + 3-tier compute. Planner pushed back that v1 should ship a minimal slice to reduce surface area. User's latest constraints ("core must work with just an LLM key") reinforce the pushback: core-path invariant forbids requiring any paid billing integration to boot.

## Decision (v1 shape — effective through P4)

### Core-path invariant
Rova boots and runs without any billing integration configured. A fresh clone + LLM key + `scripts/run-user-flow.sh` runs free-tier forever for a single user. Razorpay + Stripe are **opt-in production concerns**, not required for development or self-hosted deployment.

### v1 (P0–P4)
- **Single flat subscription tier** (name TBD — probably "Rova Core"). One monthly price INR (Razorpay) and one monthly price USD (Stripe), geo-routed (prior ADR-008 still valid).
- **One free tier** with daily USD budget cap enforced pre-flight in the LLM gateway (ADR-024).
- **Platform-key-only** for LLM calls in v1. All usage billed inside the flat subscription up to the daily cap. Over-cap = blocked call, not overcharge.
- **No PAYG invoicing in v1.** Usage is tracked in `usage_events` for future use, not billed.
- **No BYOK in v1.** Architecture supports it (LiteLLM key layer) but UI surface is disabled with "Coming soon".
- **No compute tiers in v1.** All runs use the shared DockerSandbox. Architecture supports E2B/Modal adapters (ADR-022) but the tier-selection UI is hidden.

### v1.1 (P5)
- **BYOK** turned on. User can add per-provider keys in `/settings/keys`; platform-key fallback with margin.
- **PAYG** turned on. Daily-cap replaced by monthly-cap with invoice-for-overage; line items per `(role, model, tokens, USD)`.
- **Margin** configured per-tier in `pricing_config` table (not hardcoded).

### v1.2 (P6+)
- Compute tiers enabled. E2B/Modal adapters selectable. Priced per-tier.

## Alternatives considered
1. **Ship full matrix (sub + PAYG + BYOK + margin + compute tiers) in v1.** Rejected by planner; user implicitly accepted. Too much surface area, too much billing code on a pre-product-market-fit path, and violates core-path invariant.
2. **BYOK-only, no platform key.** Rejected. Platform key is what lets a paying user "just work" without friction. BYOK is an upgrade for power users.
3. **Usage-based only, no subscription.** Rejected. Subscription revenue funds the platform LLM spend; pure PAYG on expensive frontier models bleeds margin.

## Consequences
- The existing `subscriptions` table (Razorpay) carries over. Stripe path stays env-gated per ADR-008.
- A `daily_budget_usd` column on `profiles` (default from tier) is the pre-flight cap target (ADR-024).
- `/dashboard/pricing` surfaces **one paid tier** plus free. All higher-tier marketing copy removed from v1 UI.
- `/settings/keys` (BYOK) ships in v1 as a **disabled card** with "Coming in v1.1" — no backend code per `PRINCIPLES.md §3`.
- `/settings/compute-tier` does not ship in v1.

## References
- ADR-008 (dual-gateway Razorpay+Stripe) — still valid.
- ADR-024 (LLM gateway) — meters and caps.
- `PRINCIPLES.md §3` feature-completeness rule.
- `agent-workspace/05-research/control-data-plane-and-billing.md`
