# Phase 2 v3 architect plan

**Date:** 2026-05-02
**Status:** Ratified by orchestrator. User authorized autonomous execution while AFK.

## Decisions ratified (architect's three trade-offs)

1. **Component catalog v1 = prior-art's 12** (Section, Heading, Markdown, KPI, Table, Chart, Card, Form, Action, Status, Image, Empty). NOT the draft list. Drops ChatThread/Timeline/AgentNote in favor of multi-host portability + competitive-research table-stakes.
2. **Chat is a separate rail surface, not a component.** UI surface stays multi-host-renderable. HITL flows through `Form` component with `ActionRef.kind = "agent_message"` so submit posts an agent message — HITL semantics preserved without coupling spec to chat widget.
3. **2g-billing pulled forward before 2h.** Minimum sellable = 2b → 2f → 2g-billing (5 slices). SEO Auditor refactor (2h) → Phase 2.5 if pressure demands.

## Vision change anchored

- Multi-tenant SaaS (NOT single-tenant). Real RLS. Every user has multi-provider key vault.
- Razorpay billing (env keys exist). Indian + intl coverage.
- Dynamic UI is first-class engine primitive — agent generates persistent per-(user, goal) dashboards.
- Chat woven into every product run via separate rail.
- HITL Primitive A is a `Form` component the agent emits into the surface.
- Speed > polish. Founder is in financial debt.

## Slice order

| # | Slice | Size | Boundary justification |
|---|---|---|---|
| 2b | Multi-tenant auth + RLS hardening + Razorpay env wiring | M | Foundation; nothing safe without it |
| 2c | `system/ui.py` engine primitive + storage + JSON-Schema validator | M | Pure backend; testable without UI |
| 2d | Component catalog + renderer + Realtime wiring + `/g/[goal_id]` shell | L | First user-visible surface |
| 2e | Chat thread per goal + nudge → run wiring | M | Plugs into 2d's shell |
| 2f | CareerOps refactor onto primitive (starter spec + skill emissions) | M | First sellable product on new shape |
| 2g-billing | Razorpay plans + checkout + webhooks + plan enforcement + `/settings` BYOK UI | M | First paying customer reachable here |
| 2h | SEO Auditor refactor onto primitive | M | Defer to Phase 2.5 if pressure says ship |

## Slice 2b — Multi-tenant auth + RLS + Razorpay env

**Inputs:** existing `user_llm_keys` shape (verify against `supabase/migrations/003_user_llm_keys.sql`), Google + magic-link auth flows already built, Razorpay keys in `.env`.

**Outputs:**
- Signup live; `auth.users` populated.
- RLS enabled with `user_id = auth.uid()` policy on every `agent_*`, `ext_*`, plus new `subscriptions`, `plans`, `webhook_event` tables.
- Owner-email gate code DELETED.
- Razorpay client initialized server-side (no UI yet).
- `webhook_event` table from day one for idempotency.
- **First commit must include the two-user RLS leak test (Risk 3).** Two users, run one's CareerOps, assert user-2 cannot SELECT user-1's `ui_surface*`, `chat_*`, `agent_*` rows. This test gates every subsequent slice.

**Touches:** `supabase/migrations/00X_multi_tenant_rls.sql`, `app/src/utils/supabase/`, `rova-agent/.../db.py` (replace owner-email guards with `request.user_id`), middleware in `app/src/middleware.ts`.

**Commits (5):**
1. rls-migration
2. auth-policy-purge (owner-email gate removal across the codebase)
3. razorpay-env-wire (client init, no UI)
4. owner-gate-burn (final pass — code search and removal)
5. NORTH-STAR Phase tracker tick (one commit per the rule)

## Slice 2c — `system/ui.py` engine primitive

**Inputs:** 12-component JSON Schema (catalog v1), RFC-6902 patch lib (`jsonpatch` Python).

**Outputs:**
- `UISurface.get_or_create / replace / patch / set_data`.
- Agent tools registered in LiteLLM tool-defs the same way `system/skills.py` registers existing tools.
- `ui_surface` + `ui_surface_event` tables.
- Postgres trigger broadcasting on event insert via `realtime.send`.
- JSON Schema validator (component-catalog) + caps (≤25 components, ≤5 charts, ≤100 rows/Table) + snapshot rule (force replace at version % 20).

**Touches:** `system/ui.py` (new), `system/component_schema.py` (new), `supabase/migrations/00Y_ui_surface.sql`, agent prompt updated with tool docs.

**Commits (5):** migration-ui-tables / catalog-jsonschema / system-ui-py / agent-tool-registration / phase-tracker-tick

### Storage

**`ui_surface`** (one row per `(user_id, goal_id)`)

| Column | Type |
|---|---|
| id | uuid pk |
| user_id | uuid not null fk auth.users |
| goal_id | uuid not null |
| product | text not null |
| current_spec | jsonb not null |
| current_version | int not null default 1 |
| created_at, updated_at | timestamptz |

Unique `(user_id, goal_id)`. Index `(user_id, goal_id)`. RLS `user_id = auth.uid()`.

**`ui_surface_event`** (append-only patch log)

| Column | Type |
|---|---|
| id | uuid pk |
| surface_id | uuid not null fk on delete cascade |
| run_id | uuid null |
| version | int not null (monotonic per surface) |
| kind | text check in ('replace','patch','set_data') |
| payload | jsonb not null |
| emitted_by | text check in ('agent','user','cron') |
| created_at | timestamptz |

Index `(surface_id, version)`. Snapshot rule: every 20th event must be `kind='replace'` (validator-enforced). Postgres trigger calls `realtime.send('surface:'||surface_id, payload_jsonb)` on insert.

### `system/ui.py` API

```python
class UISurface:
    @classmethod
    async def get_or_create(*, user_id, goal_id, product, starter: dict | None) -> UISurface

    async def replace(*, run_id, spec: dict) -> int                  # returns version
    async def patch(*, run_id, ops: list[dict]) -> int               # RFC-6902
    async def set_data(*, run_id, data: dict) -> int                 # hot path
    @property
    def current_spec(self) -> dict
```

Agent tools auto-derived (LiteLLM): `ui_replace(spec)`, `ui_patch(ops)`, `ui_set_data(data)`.

**Validation flow:** every call → assemble next spec → `jsonschema.validate(spec, COMPONENT_CATALOG_SCHEMA)` → check caps → snapshot rule (force replace if version % 20 == 0 and kind=patch) → write `ui_surface` (UPDATE current_spec/version) + insert `ui_surface_event` in one tx → trigger broadcasts.

### Spec format pick

**Flat list of components with id refs + separate `data` section, JSON-Schema-validated** (A2UI shape simplified).

Why:
- LLMs edit flat lists with id refs more reliably than deep trees.
- Patches address by id, not path string — robust to reordering.
- `data` separate from structure: cron refreshes data without an LLM call.
- Round-trip JSON validates and `json.dumps`-es. Multi-host renderable.

Reject JSX-as-data (locks to React) and nested-tree (LLM-fragile).

## 12-component catalog v1

| Type | Props (high-level) | Use |
|---|---|---|
| `Section` | `{title?, children: id[]}` | Only layout primitive |
| `Heading` | `{text, level: 1\|2\|3}` | Page/section titles |
| `Markdown` | `{text}` (DOMPurify-sanitized) | Body copy |
| `KPI` | `{label, value, delta?, deltaDirection?, sparkline?: number[]}` | Hero numbers |
| `Table` | `{columns: [{key,label,type}], rows, pagination?}` | Job lists, finding lists |
| `Chart` | `{kind: line\|bar\|area\|pie, series, xAxis?, yAxis?}` | Score trend, severity breakdown |
| `Card` | `{title?, body: id[]}` | Boxed group of components |
| `Form` | `{schema, uiSchema?, submit: ActionRef}` | RJSF-driven HITL inside surface |
| `Action` | `{label, kind: primary\|secondary\|danger, onClick: ActionRef}` | Re-run, accept-fix, etc. |
| `Status` | `{label, kind: success\|warning\|error\|info\|pending}` | ATS pill, severity pill, run state |
| `Image` | `{src, alt, width?, height?}` (allowlisted hosts) | Resume preview, screenshot |
| `Empty` | `{title, body?, action?: ActionRef}` | Activation/no-data state |

**Defer to 2.5:** Tabs, Timeline. ChatThread/AgentNote are NOT components — chat lives in the chat rail.

`ActionRef` shape: `{kind: "agent_message", prompt: string} | {kind: "tool", name: string, args: object}`. No URL navigation in v1.

## Slice 2d — Component catalog + renderer + Realtime wiring

**Outputs:**
- `app/src/components/ui-surface/{Section,Heading,Markdown,KPI,Table,Chart,Card,Form,Action,Status,Image,Empty}.tsx`.
- `<Surface spec={...}/>` renderer walking flat-list-with-refs.
- DOMPurify on Markdown. recharts for Chart. `@rjsf/core` v6 for Form.
- Supabase Realtime channel `surface:{id}` subscribed.
- `/g/[goal_id]` page shell rendering live spec with HMR-style patches.

**Commits (6):** components-base-6 (Section/Heading/Markdown/KPI/Card/Status) / components-rest-6 (Table/Chart/Form/Action/Image/Empty) / renderer-page / realtime-wiring / dompurify-image-allowlist / phase-tracker-tick

### Realtime wiring

- Trigger on `ui_surface_event INSERT` calls `realtime.send('surface:'||surface_id::text, jsonb_build_object('kind',NEW.kind,'version',NEW.version,'payload',NEW.payload))`.
- Frontend uses Supabase JS client `.channel('surface:'||id).on('broadcast', {event: 'patch'}, handler).subscribe()`.
- Auth: Supabase Realtime checks RLS on the user's session JWT.
- Backpressure v1: agent prompt rule "coalesce — emit one final update before returning." Renderer debounces 100ms. If channel overflows (>50 msgs/sec), client falls back to polling `select * from ui_surface where id=$1`.

## Slice 2e — Chat thread + nudges

**Outputs:**

**`chat_thread`**

| Column | Type |
|---|---|
| id | uuid pk |
| user_id | uuid not null fk |
| goal_id | uuid not null |
| created_at | timestamptz |

Unique `(user_id, goal_id)`. RLS `user_id = auth.uid()`.

**`chat_message`**

| Column | Type |
|---|---|
| id | uuid pk |
| thread_id | fk on delete cascade |
| role | text check in ('user','agent','system','tool') |
| content | text |
| tool_call | jsonb null `{name, args, result?}` |
| surface_event_id | uuid null fk (links agent messages to the surface patch they made) |
| run_id | uuid null |
| created_at | timestamptz |

Index `(thread_id, created_at)`. RLS via thread → user.

**Behavior:**
- One thread per `(user_id, goal_id)`.
- User message → enqueues agent run → agent emits `ui_*` patches mid-or-post-run.
- HTTP polling v1 (SSE deferred to 2.5).
- Spec-patch + chat-message in same DB transaction (atomicity rule from prior-art doc §2.8).

**Commits (4):** chat-tables / chat-rail-ui / nudge-spawns-run / phase-tracker-tick

## Slice 2f — CareerOps refactor

**Outputs:**
- `products/career-ops/ui_starter.json` (KPI grid: jobs matched / PDFs generated / ATS≥80; Empty state with sample).
- Skills patched to call `ui_set_data` at run end (1 emission/run, not streaming — defer to 2.5).
- Per-match Card with source attribution + ATS Status pill + PDF Image link.
- Missing-context HITL emitted as `Form` component patched into surface.
- Old plain-HTML form/table burned inline.

**Where in skill code (before/after):**

CareerOps job-search skill, *after*:
1. At start: `surface = await UISurface.get_or_create(user_id, goal_id, "career-ops", starter=load_starter())`.
2. Mid-run: still writes `ext_career_ops.match` rows for durable record.
3. At end: `await surface.set_data(run_id=run.id, data={"matches": n, "pdfs": k, "rows": [...]})`.
4. If missing context (e.g., seniority): `await surface.patch(run_id=run.id, ops=[{op:"add", path:"/components/c-form", value:{type:"Form", props:{schema:..., submit:{kind:"agent_message", prompt:"context-update"}}}}, {op:"add", path:"/components/c-root/children/-", value:"c-form"}])` — pause until reply via the chat thread.

**Commits (5):** career-ops-starter-spec / skill-emit-set-data / hitl-form-component-path / burn-legacy-html-ui / phase-tracker-tick

## Slice 2g-billing — Razorpay + BYOK + plan gate + `/settings`

**Outputs:**
- `subscriptions`, `plans`, `webhook_event` tables.
- `/api/razorpay/webhook` handler with idempotency on `webhook_event.razorpay_event_id`.
- `/settings` rendered from a starter spec (multi-key vault, plan card, usage card, invoice list) — eats own dog food.
- Plan-enforcement middleware on run-start.
- Login subhead replaced (kill "AI employee for social growth").

### Razorpay schema

**`plans`** (seed rows)

| Column | Type |
|---|---|
| id | uuid pk |
| slug | text unique (`free`,`weekly`,`pro_monthly`,`pro_annual`) |
| razorpay_plan_id | text (per env: test/live) |
| interval | text |
| amount_inr | int |
| amount_usd | int |
| run_cap_per_month | int null |
| feature_flags | jsonb |
| is_active | bool |

**`subscriptions`**

| Column | Type |
|---|---|
| id | uuid pk |
| user_id | fk unique |
| razorpay_customer_id | text |
| razorpay_subscription_id | text null |
| plan_id | fk |
| status | text check in ('active','authenticated','paused','cancelled','expired','halted','past_due') |
| current_period_start | timestamptz |
| current_period_end | timestamptz |
| cancel_at_period_end | bool |

RLS `user_id = auth.uid()`.

**`webhook_event`** (idempotency)

| Column | Type |
|---|---|
| id | uuid pk |
| razorpay_event_id | text unique not null |
| event_type | text |
| payload_jsonb | jsonb |
| processed_at | timestamptz null |
| received_at | timestamptz |

Service-role only.

### Webhooks to handle

- `subscription.activated` — flip status to `active`, set period.
- `subscription.charged` — extend `current_period_end`, log invoice.
- `subscription.cancelled` — set `cancel_at_period_end` or status `cancelled`.
- `subscription.paused` / `subscription.resumed` — flip status.
- `subscription.halted` / `subscription.expired` — flip status, gate runs.
- `payment.failed` — log; rely on Razorpay dunning retries.
- `payment.captured` — invoice receipt for one-off Orders (e.g., weekly SKU).

### Test → live flow

Both keys in env (`RAZORPAY_KEY_ID_TEST`, `RAZORPAY_KEY_ID_LIVE`); plan rows store both `razorpay_plan_id_test` and `razorpay_plan_id_live`; selector based on `RAZORPAY_MODE` env. Run a sandbox subscription end-to-end before flipping `RAZORPAY_MODE=live`.

### Pricing tiers (seed `plans`)

| Tier | INR | USD | Run cap | Gates |
|---|---|---|---|---|
| Free | ₹0 | $0 | 1 run / product / month | Full output on first run; second run gated |
| Weekly | ₹399 | $4.99 | 5 runs / week | All products; cancel anytime; Razorpay Order |
| Pro Monthly | ₹1,499 | $19 | 30 runs / month | All products + chat-nudges + PDF export |
| Pro Annual | ₹14,999 | $189 | 360 runs / year | Same as Pro Monthly, 17% off |
| Enterprise | "contact" | — | unlimited | Decoy; do not build self-serve |

BYOK lets us avoid credit-meter complexity — flat subscription, user pays own LLM bill.

**Commits (5):** billing-tables / razorpay-webhook / settings-starter-spec / plan-enforce-middleware / phase-tracker-tick + login-subhead-fix

## Multi-provider key vault deltas to `user_llm_keys`

Verify on-disk shape from `supabase/migrations/...003_user_llm_keys.sql` first.

- Need: multi-key-per-provider. Likely existing PK is `(user_id, provider)`; change to `id uuid pk` with index on `(user_id, provider)` and a nullable `label text` column.
- Add: `last_test_status text check in ('untested','ok','failed')`, `last_test_at timestamptz`, `last_used_at timestamptz`, `is_default bool default false` (enforced one-default-per-`(user_id,provider)` via partial unique index).

## RLS audit checklist

| Table | Policy |
|---|---|
| `agent_runs` | `user_id = auth.uid()` |
| `agent_observations` | `user_id = auth.uid()` |
| `agent_memory_long` | `user_id = auth.uid()` |
| `ext_seo_auditor.*` (every table) | `user_id = auth.uid()` |
| `ext_career_ops.*` (every table) | `user_id = auth.uid()` |
| `ui_surface` | `user_id = auth.uid()` |
| `ui_surface_event` | via join to `ui_surface.user_id` |
| `chat_thread` | `user_id = auth.uid()` |
| `chat_message` | via join to `chat_thread.user_id` |
| `subscriptions` | `user_id = auth.uid()` |
| `plans` | public read, no write |
| `webhook_event` | service-role only (no user policy) |
| `user_llm_keys` | `user_id = auth.uid()` (verify exists) |

## Engine gaps Phase 2 v3 surfaces

1. Existing HITL primitive (rjsf side-panel) doesn't fit chat-woven model. Migration: side-panel rjsf becomes a `Form` component the agent patches into the surface; submit posts an agent message instead of resolving a Future.
2. `agent_observations` writes are owner-email scoped today. Need `user_id` propagation through the run loop. 2b removes; verify every observation/memory write site.
3. Run lifecycle has no concept of "interruptible by user nudge." v1 ships "finish current step then incorporate." Mid-run abandon is 2.5.
4. No starter-spec loader. New convention: `products/<slug>/ui_starter.json` is loaded by `UISurface.get_or_create`. Where does `goal_id` get minted? In 2e on first chat message.
5. Plan enforcement at run-start. New middleware in 2g — `RunGate.check(user_id, product)` from the run dispatcher.

## Risks (top 3)

1. **Razorpay webhook idempotency or signature-verification bug ships paying customers a broken state.** Mitigation: 2b includes `webhook_event` table from day one; webhook handler in 2g writes the row before processing, no-ops on duplicate `razorpay_event_id`. Test in Razorpay test mode end-to-end before flipping live keys.
2. **Agent over-emits or emits invalid spec, surface goes blank.** Mitigation: hard caps in validator (25 components / 5 charts / 100 rows), snapshot every 20 events, renderer falls back to last-known-good spec on validation failure + surfaces "agent emitted invalid update" in chat. Build the validator first (2c) so 2d-2f cannot ship around it.
3. **RLS gap leaks one user's surface to another.** Mitigation: 2b includes a test that creates two users, runs one's CareerOps, asserts user-2 cannot SELECT user-1's `ui_surface*`, `chat_*`, `agent_*` rows even with raw SQL via service-role-bypassed-on-purpose test. **This test must pass before 2c lands.**

## DEFER list (explicit)

- Streaming partial UI updates within a single LLM turn → Phase 2.5
- CRDT / multi-writer surfaces → Phase 3+
- Email / mobile / iframe-embed renderers → Phase 3
- Marketing site → Phase 3
- Per-user analytics dashboards → Phase 3
- Org/team multi-user → not on roadmap
- Mid-run abandon-and-restart on user nudge → Phase 2.5
- SEO Auditor refactor onto primitive (2h) → Phase 2.5
- Streaming chat → HTTP polling v1; SSE in 2.5
- Tabs / Timeline components → 2.5
- Razorpay customer-portal embed → use Razorpay-hosted in v1
- Snapshot/replay UI (admin time-travel) → 2.5

## What this enables for Phase 4+

A new product (e.g. Finance/CFO) ships as:
1. New directory `products/<slug>/` with skills + tools + migrations + `ui_starter.json`.
2. Skills emit `ui_set_data(...)` and occasionally `ui_patch([...])` — same primitive, no renderer changes.
3. Plan rows updated if product has product-specific gates.
4. Chat thread, surface storage, RLS, Realtime, billing all reused unmodified.

The primitive supports this. Does NOT support: per-product custom React components, per-product custom routes, per-product data not on the spec/data shape.

## Sources

- [Razorpay Subscriptions Webhook Events](https://razorpay.com/docs/webhooks/subscriptions/)
- [Razorpay Subscriptions Integration Guide](https://razorpay.com/docs/payments/subscriptions/integration-guide/)
- [Razorpay Subscription Test Mode](https://razorpay.com/docs/payments/subscriptions/test/?preferred-country=IN)
- `agent-workspace/02-outputs/phase-2-competitive-research-2026-05-02.md` (sellable shape, pricing, trust patterns)
- `agent-workspace/02-outputs/phase-2-generative-ui-prior-art-2026-05-02.md` (A2UI shape, JSON Patch, 12-component catalog)
