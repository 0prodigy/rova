# Brief 40 — End-to-End Tests (one per launch-bar feature)

## Model + thinking level
Sonnet.

## Inputs to read
- `/Users/prodigy/prodigy/social-agent/PRINCIPLES.md` §3, §7 (launch bar)
- `/Users/prodigy/prodigy/social-agent/agent-workspace/00-plan/20-wave-plan.md` (DoD per wave)

## OSS inspiration
- `langchain-ai/social-media-agent/e2e/` if present — pattern for agent testing with fake LLM.
- Playwright patterns for Next.js auth flows.

## Scope
One E2E test per launch-bar feature. Test types:
- **Playwright** (UI + API, real browser) for Next.js flows.
- **Python pytest** for rova-agent graph tests (already partially covered per-brief; this brief adds the cross-service integration test).

Tests to implement / verify:

1. **Auth + subscription** (`app/tests/e2e/auth-sub.spec.ts`): signup, land on dashboard, go to pricing (IN), pay via Razorpay test, tier updated, gated route now allowed.
2. **Account connect** (`app/tests/e2e/account-connect.spec.ts`): enter Zernio key, connect LinkedIn via sandbox OAuth redirect (use recorded redirect), account row appears in grid.
3. **F-07 tick end-to-end** (`rova-agent/tests/integration/test_f07_e2e.py`): stand up rova-agent locally, point to Supabase test project, fake Tavily + Zernio responses, post signed `/runs` with `goal=f07`, assert observations + approval_queue rows land, assert checkpoint persists.
4. **F-08 tick end-to-end**: same for F-08.
5. **Approval** (`app/tests/e2e/approval.spec.ts`): seed approval row, click approve, assert Inngest event fired (use Inngest dev server), rova-agent resume observed.
6. **Observation log** (`app/tests/e2e/observations.spec.ts`): seed 20 observations, visit run page, verify filters + search work.
7. **Usage dashboard** (`app/tests/e2e/usage.spec.ts`): seed `usage_events`, verify monthly total matches.
8. **Guardrail block** (`rova-agent/tests/integration/test_guardrail_block.py`): fake LLM produces toxic text, assert block + guardrail_events row.
9. **Stripe** (skipped when env disabled): replay webhook fixture, verify subscription inserted.
10. **Adapters capability** (`app/tests/e2e/adapters.spec.ts`): accounts grid shows 2 active + 12 coming-soon; coming-soon buttons disabled.

## Out of scope
- Unit-test padding (principle §2 — no test theater).
- Load / stress tests.

## Files to create/modify
- NEW `app/tests/e2e/*.spec.ts` files above.
- NEW `rova-agent/tests/integration/*.py` files above.
- NEW `infra/ci/github-actions/ci.yml` — runs Playwright + pytest against seeded Supabase test project.
- MOD `app/package.json` / `rova-agent/pyproject.toml` test scripts.

## Contract
- Tests hit **real** external services in test mode where available (Razorpay test keys, Supabase test project, Inngest dev server). Where not possible (Zernio posting), use recorded `respx` fixtures.
- Every test seeds its own data and cleans up on teardown.

## Definition of done
- [ ] CI green on `main` branch.
- [ ] Every launch-bar feature has at least one corresponding green E2E run.
- [ ] Flaky test rate ≤1% over 10 runs.
- [ ] Progress log.

## Progress log path
`/Users/prodigy/prodigy/social-agent/agent-workspace/02-outputs/40-e2e-tests/log.md`
