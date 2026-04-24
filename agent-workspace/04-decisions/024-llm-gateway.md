# ADR-024 — LLM gateway + BYOK + model routing

**Status:** ACCEPTED — 2026-04-25.
**Owner:** rova-planner.
**Depends on research:** `agent-workspace/05-research/control-data-plane-and-billing.md`.

## Context
Every LLM call must be (a) metered (tokens, USD, latency, model) against `usage_events`, (b) rate-limited per user and per tier, (c) cost-capped with a daily USD ceiling enforced **before** the call, (d) task-routed (planning / execution / classify / content-gen) with provider fallback, (e) BYOK-capable (user-supplied key passes through without platform margin) or platform-key (with markup). Core-path invariant requires OSS self-host.

## Decision
**LiteLLM Proxy, self-hosted, as the sole outbound LLM egress point.** All Rova agent services and Next.js server routes call `http://litellm:4000` via the OpenAI-compatible endpoint; no service imports a provider SDK directly.

### Configuration layers
1. **Model router config** (`litellm-config.yaml`, versioned in repo) — declares model groups by role:
   - `rova-plan` → Claude Opus 4.6/4.7 primary → GPT-4.1 fallback → Gemini 2.5 Pro fallback
   - `rova-exec` → Sonnet primary → GPT-4.1-mini fallback → Gemini 2.0 Flash fallback
   - `rova-classify` → Haiku primary → Gemini 2.0 Flash fallback
   - `rova-content-image` → resolved via ADR-029 provider registry (this gateway does not directly talk to image providers)
   Agents request by role (`model: "rova-exec"`), never by concrete model. Swapping providers is config-only.
2. **Key layer** — LiteLLM team keys per Rova user. `key_source` column on the key metadata distinguishes `platform` vs `byok`. BYOK keys pass through without per-token margin; platform keys apply the configured margin bps.
3. **Meter layer** — every request emits a Redis Stream event consumed by a Python worker that writes to `usage_events` (model, prompt_tokens, completion_tokens, USD estimate, `key_source`, `run_id`, `user_id`). No call is untracked; the gateway rejects requests without a valid team key.
4. **Limit layer** — `upstash-ratelimit` OSS (sliding window + token bucket) keyed by `(user_id, tier)`. Daily USD cap enforced via a lightweight pre-flight: worker maintains a rolling 24h sum in Redis; LiteLLM custom `callback_module` blocks the call if projected cost would breach the cap.
5. **Trace layer** — LiteLLM's built-in Langfuse callback fires on every call; trace id propagated from the agent run so a single Langfuse trace covers plan → all LLM calls → outcome.

### Routing contract (enforced at gateway)
- Requests must include headers: `x-rova-run-id`, `x-rova-user-id`, `x-rova-role`.
- Missing header → 400. Unknown role → 400. This forces every caller to make provenance explicit.

### BYOK flow
- User adds their key(s) in `/settings/keys`. Keys encrypted at rest (pgcrypto) with a KMS-backed DEK; decrypted only in-memory in the LiteLLM master process.
- On request, gateway resolves the role to the user's BYOK key for that provider if present; else falls back to platform key + margin.
- BYOK keys never leak into Langfuse traces (redaction list: all `*_api_key`, `authorization` headers).

## Alternatives considered
1. **Direct provider SDKs per service.** Rejected: loses uniform metering, BYOK, fallback, and couples each service to a provider version.
2. **OpenRouter (paid aggregator).** Rejected for core path: violates core-path invariant. Kept as an **opt-in upgrade** — a user can point LiteLLM at OpenRouter as an upstream if they prefer.
3. **Portkey / Helicone / other gateways.** Evaluated shallowly; LiteLLM is the OSS leader for self-host, has the richest router config, built-in Langfuse callback, and matches our Python-native agent runtime.
4. **Build our own gateway.** Rejected: `PRINCIPLES.md §4` OSS-first; LiteLLM substantially solves it.

## Consequences
- `docker-compose.yml` must include `litellm` (see ADR-030).
- Every agent tool/workflow that calls an LLM uses the OpenAI-compatible SDK pointed at `LITELLM_BASE_URL`. No `anthropic` or `openai` or `google-generativeai` SDKs imported in app code except via LiteLLM's own deps.
- `usage_events` schema gets `key_source` (enum: `platform` | `byok`) and `role` columns. Migration deferred to ticket T-W6-001 (billing wave).
- Cost enforcement is pre-flight, not post-hoc. A user at cap sees a typed error (`x-rova-budget-exceeded`), not silent success then overcharge.
- If LiteLLM upstream breaks a needed feature, we copy its core classes into `rova-agent/src/rova_agent/llm/` with attribution and pin, per `PRINCIPLES.md §4`.

## v1.81+ Breaking Changes

**`/health` requires master-key authentication starting in LiteLLM v1.81.** Unauthenticated probes (container healthchecks, readiness scripts) must use `/health/liveliness` instead; calling bare `/health` without the `Authorization: Bearer <master-key>` header returns HTTP 401. We pin `litellm/litellm:v1.81.12-stable.patch.2` in `docker-compose.yml`; any upgrade must re-verify this endpoint contract. All Rova health probes — `docker-compose.yml` healthcheck and `scripts/run-user-flow.sh` poll loop — are wired to `http://localhost:4000/health/liveliness`.

## References
- `agent-workspace/05-research/control-data-plane-and-billing.md`
- LiteLLM docs: https://docs.litellm.ai/
- Redis Streams: https://redis.io/docs/data-types/streams/
- `agent-workspace/00-plan/10-architecture-v2.md` §4.5.
