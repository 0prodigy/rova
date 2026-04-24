# ADR-031 — Capability doctrine: platforms as accelerators, not prerequisites

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Source:** direct user directive 2026-04-25: *"all llm should prompt them to integrate for fast goal progress but not a mandatory thing... my goal is to get me 10 interview it's not necessary to have linkedin... our agent will help him plan the task find competitor create an ad campaigns, ask him to register on google search console... agent can direct request access if possible."*

## Context
Rova's pivot thesis is a **generic goal-completion agent**, not a social-media tool. The previous architecture implicitly treated connected platforms as the unit of work. That framing fails user-stated goals like "get me 10 interview calls" (LinkedIn helpful but not required — resume + job-portal scraping + per-role resume tailoring + browser apply does the work) and "kickstart my business" (linked social accounts helpful but not required — competitor research + ad campaigns + Google Search Console setup + access-request flows do the work).

## Decision

**The core goal loop completes with zero platform integrations connected. Integrations are capabilities the agent offers when they accelerate a specific run; the agent never blocks on them unless the capability is the only way to produce the outcome.**

### Capability classes (replaces / clarifies prereq_spec)
Every goal's `prereq_spec` (authored by the planner LLM at intake — ADR-020) classifies each prerequisite into exactly one class:

| Class | Meaning | Intake behaviour | Mid-run behaviour |
|-------|---------|------------------|-------------------|
| `required` | The outcome cannot be produced without this. | Intake interrupt blocks until satisfied. | If lost (e.g. token revoked), run pauses with `wait_reason=prereq_fix`. |
| `accelerator` | Improves throughput, quality, or cost of the run. | Not blocking. Surfaced as a suggestion card on goal-start. | Agent may re-offer during the run when it would unblock the next action. User dismisses or connects. Run proceeds either way. |
| `informational` | Agent asks for small bits of context that shape plan quality (target role, geography, budget). | Collected in intake chat, not a connection. | Re-asked mid-run if the plan pivots. |

Examples:
- **"Get me 10 interview calls"**: `required = {resume_file, target_roles[], geography, weekly_send_budget}`; `accelerator = {linkedin_connected, meta_ad_account, email_for_outreach}`; `informational = {career_story, salary_band}`.
- **"Kickstart my business"**: `required = {business_description, target_customer, launch_timeline}`; `accelerator = {google_search_console, meta_ad_account, twitter_connected, domain_owned}`; `informational = {budget, competitor_list}`.
- **"Land brand collaborations via Instagram" (F-08)**: `required = {niche, target_brand_tier, content_style}`; `accelerator = {instagram_connected, email_for_outreach, media_kit}`; `informational = {past_collabs}`. Even this — the flagship IG goal — does not hard-require IG to be connected: the agent can draft the DM, surface it for manual send, and still close outcomes.

### Universal copy-content fallback (hard rule)
Every agent-authored outbound action — message, post, comment, email, DM, application — is emitted in two modes simultaneously:
1. **Automated-send mode**, if the relevant capability is connected and the user's approval mode permits it (per ADR-028 approval queue).
2. **Copy-content mode**, always available. The approval-queue card shows the exact text + destination + one-click copy + "I sent it" confirmation.

Copy-content is **not a degraded path**. It is a first-class outcome path. A goal can be completed entirely in copy-content mode across every action. The agent tracks "user-confirmed-sent" outcomes the same way it tracks "automation-sent" outcomes, and learns from both.

### Access-request pattern
When a capability supports programmatic access-request (Google Search Console domain verification, Meta Business access, analytics OAuth, calendar invite acceptance, etc.), the agent **drafts the request and hands it to the user to approve/send**, rather than asking the user to figure out how to grant access. The request is itself a typed action in the approval queue.

### Loud failure surfaces
When any automated path hits a blocker (rate limit, auth expiry, platform anti-automation response, scrape failure), the agent **immediately**:
1. Writes a loud alert to the operator UI (`agent_runs.wait_reason='prereq_fix'` if retry-able, `'none'` + `operator_alerts` row if catastrophic).
2. Falls through to copy-content mode if the action is produce-able without the capability.
3. Proposes the minimal next step the user can take (reconnect, upgrade to opt-in paid adapter, skip to alternative route).
Silent failure or silent degradation is a review-blocker.

### Shipping priority consequence
This doctrine **re-sequences the waves**:
- P1 ships the **capability-free core goal loop** using browser + LLM-only tools. At least one goal must be demonstrably completable without any platform integration connected (likely "get me N interview calls" via job-portal scrape + browser apply + resume tailoring).
- P2+ ship platform capability tiles in parallel, each as an independent wave. Connecting them accelerates but never unblocks.
- The flagship F-07 and F-08 goals both meet their KPI vectors in copy-content mode before platform automation is counted as done.

## Alternatives considered
1. **Platform-first scaffolding (previous assumption).** Rejected by user directive. Optimising for integrations delayed shipping a working goal loop.
2. **Hard-require integrations for each goal.** Rejected — user explicitly wants integrations to be accelerators.
3. **Copy-content as an optional feature flag.** Rejected — user explicitly wants it as a fallback that is always present.

## Consequences
- `agent_runs.prereq_spec` jsonb shape is fixed as `{required: [...], accelerator: [...], informational: [...]}`. The checker for intake interrupt only evaluates `required`.
- The approval-queue card schema gains a `copy_payload` field that is populated for every action, not just automatable ones.
- The goal-start UI renders a "Things that would speed this up" accelerator panel that is dismissible per-item and per-run, never blocking.
- Wave P1 ticket list is re-drafted with a **resume→scrape→browser-apply** reference goal completable capability-free, not an IG or LinkedIn goal.
- `rova-implementer` briefs from this point forward MUST specify which prereqs are `required` vs `accelerator` and MUST wire both copy-content and automated modes for every outbound action. Implementers shipping only the automated path will fail review.
- The agent's system prompts (per-node, versioned in `rova-agent/prompts/`) incorporate this doctrine verbatim: "Never block on an accelerator; always provide a copy-content path; surface blockers loudly."

## References
- `agent-workspace/05-research/goal-completion-agents.md`
- `agent-workspace/05-research/karpathy-doctrine.md` (terse structured output; single-scalar outcome per tick)
- User directive 2026-04-25 (conversation log)
