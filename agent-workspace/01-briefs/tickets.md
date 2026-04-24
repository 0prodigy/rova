# Rova — Tickets board

Living list. Planner appends; implementer moves status.

| ID | Title | Wave | Agent | Depends on | Status | Complexity |
|----|-------|------|-------|------------|--------|------------|
| T-P0 | Capability-free core stack skeleton | P0 | rova-implementer | ADRs 020/022/024/026/028/030/031 | M1–M7 landed; M8 integration tickets filed | L |
| T-P0-M7 | Supabase-local E2E fix + Zernio residue cleanup | P0 | rova-implementer | `06-playbooks/supabase-local-e2e.md`, `02-outputs/T-P0/planner-decisions.md` | DONE | S |
| T-BACKLOG-001 | Fix pre-existing lint errors in legacy social + billing lib files | Backlog | — | — | QUEUED | S |
| T-BACKLOG-002 | Add `llm_call` to `usage_category` ENUM (new migration); `usage/route.ts:75` currently filters on a value that doesn't exist in the ENUM so returns 0 forever. Pre-existing behaviour (same as `zernio_call` query pre-M7), but semantically wrong. | Backlog | — | — | QUEUED | S |
| T-P0-M8-a | **Reconcile baseline migrations 001-004 with `app/src/lib/schema.sql`.** M7/M8 shipped with baseline migrations (`profiles`, `social_accounts`, `subscriptions`, `subscription_tier_legacy`) derived from FK error messages, not from the authoritative schema.sql. Audit column-by-column against schema.sql + app query shapes. Replace if they diverge. | P0 | rova-implementer | `app/src/lib/schema.sql`, T-P0 M7 | QUEUED | M |
| T-P0-M8-b | **Upgrade Inngest Python SDK to match CLI v1.18 dev server.** Protocol mismatch: inngest-py 0.5.18 rejects v1.18 dev-server payloads with `ServerRequest` Pydantic errors (missing `ctx`, `steps`, `use_api`). Blocks the smoke graph from executing end-to-end — POST /goal creates the run row, but Inngest callback 500s and LangGraph never runs. Fix: upgrade Python SDK to a v1-compatible release OR pin CLI to a 0.x-compatible version. | P0 | rova-implementer | ADR-026 | QUEUED | M |
| T-P0-M8-c | **ClickHouse startup port-collision on Mac Docker.** `rova-langfuse-clickhouse` fails with "Address already in use" on 8123/9000/9004/9009 during entrypoint. Hotfix in M8 handoff: Langfuse deps relaxed from `service_healthy` to `service_started`. Root-cause fix: isolate CH init, or pin a CH image that doesn't double-bind. | P0 | rova-implementer | ADR-028 | QUEUED | S |
| T-P0-M8-d | **LiteLLM `/health` requires master-key auth in v1.81+; use `/health/liveliness` for unauthenticated probes.** Hotfix applied to run-user-flow.sh + docker-compose healthcheck. Document explicitly in ADR-024. Also: `infra/litellm/config.yaml` had `store_model_in_db: true` contradicting the documented T-P0 smoke scope; fixed to `false` — confirm with ADR-024 author. | P0 | rova-implementer | ADR-024 | QUEUED | XS |
| T-P0-M8-e | **OTel collector DNS resolution fails in rova-agent.** `Failed to resolve 'otel-collector'` loops despite the collector container being on the same docker-compose network. Non-blocking for smoke (traces drop silently), but floods the agent logs. Likely a startup-order issue since otel-collector depends_on `langfuse-web` which crash-loops when ClickHouse is unhealthy (→ tied to M8-c). | P0 | rova-implementer | ADR-028, T-P0-M8-c | QUEUED | S |
| T-P0-M8-f | **Inngest signing key must be hex.** `.env.local` had `INNGEST_SIGNING_KEY=dev` which crashes the Python SDK at `bytearray.fromhex()`. M8 handoff sets a 64-char zero hex dummy. Document constraint in `.env.example` + add a startup-time validator in `settings.py`. | P0 | rova-implementer | ADR-026, T-P0-M8-b | QUEUED | XS |
| T-P1-* | Capability-free reference goal (interview calls) | P1 | — | T-P0 | blocked on P0 | — |
| T-P2-* | Operator UI rebuild with Claude design skill | P2 | — | T-P0, research task | blocked | — |
| T-P2-research-design-stack | Scout design-md + Anthropic design skills + component stack for Linear×Bloomberg aesthetic | P2 | rova-haiku-scout | — | QUEUED | S |
| T-P3-* | Memory layer (user + shared) | P3 | — | T-P1 | blocked | — |
| T-P4-* | Billing live + daily USD cap | P4 | — | T-P0 | blocked | — |
| T-P5-* | Platform adapter tiles (parallel) | P5 | — | T-P1 | blocked | — |

## Legend
- **Status**: DRAFT (in brief authoring) / READY (brief signed) / IN_PROGRESS (implementer assigned) / BLOCKED (waiting on dep) / REVIEW (implementer done, planner reviewing) / DONE (merged) / STUCK (see stuck.md)
