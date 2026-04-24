# ADR-025 — Billing model

**Status:** STUB.
**Owner:** rova-planner.
**Depends on research:** `control-data-plane-and-billing.md`.

## Context
User wants subscription + PAYG + BYOK with margin on platform-key usage. Planner pushed back that v1 should ship only flat subscription + platform-key + daily USD cap to reduce surface area; PAYG + BYOK + margin slide to v1.1. User's latest guidance forbids paid services on core path but does NOT require BYOK in v1. Razorpay (INR) lives; Stripe (USD) env-gated.

## Options considered
1. **v1 flat sub + daily USD cap only; v1.1 PAYG + BYOK + margin.** Planner-preferred.
2. **v1 ships full matrix.** User-requested, planner-flagged as too broad.
3. **v1 BYOK-only no platform key.** Violates "works out of the box for any paying user".

## Decision
TBD. Planner recommends option 1.

## Consequences
TBD.

## References
- `agent-workspace/05-research/control-data-plane-and-billing.md`
- `agent-workspace/04-decisions/008-billing-dual-gateway.md` (prior Razorpay+Stripe decision, still valid)
