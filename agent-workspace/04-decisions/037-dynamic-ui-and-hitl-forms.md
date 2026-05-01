# ADR-037 — Dynamic UI and HITL forms

**Status:** DRAFT — pending vision sign-off (2026-05-01).
**Owner:** rova-planner.
**Depends on:** ADR-035 (v3 master), ADR-028 (observability), ADR-038 (product bundle and ticket model).

## Context

The v3 platform needs two distinct frontend rendering primitives that look superficially similar but have very different threat models:

1. **High-frequency human input.** Every run produces small structured forms — collect a missing input, confirm a draft, choose between options. These are common, low-trust, and the agent emits them constantly. The risk is shape, not code.
2. **Agent-built and product-shipped UI components.** Per-product dashboards, observability widgets, custom views, and (for privileged sub-agents) per-user views generated at runtime. The risk here includes arbitrary code execution.

Collapsing these into one mechanism forces the high-frequency path to pay the full sandbox cost of arbitrary code, or forces the dynamic-component path to limit itself to JSON Schema. Neither tradeoff is right. v3 keeps them as two separate primitives with separate tables, separate renderers, and separate write gates.

## Decision

### Primitive A — `human_input_request` (the HITL form)

A pure JSON Schema input request, rendered with zero code execution.

```sql
CREATE TABLE human_input_request (
  id                 uuid PRIMARY KEY,
  ticket_id          uuid NOT NULL REFERENCES tickets(id),
  run_id             uuid NOT NULL,
  json_schema        jsonb NOT NULL,
  ui_hints           jsonb NOT NULL DEFAULT '{}'::jsonb,
  state              text NOT NULL,    -- open | submitted | cancelled
  submitted_payload  jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  submitted_at       timestamptz,
  expires_at         timestamptz
);
```

Rendering: `@rjsf/core` (react-jsonschema-form). The form fields, validation, and widget set are derived entirely from the `json_schema` column. There is no script tag, no JSX, no `dangerouslySetInnerHTML` path.

`ui_hints` is the only knob the agent has to influence appearance. Allowed keys:

| Key | Effect |
|---|---|
| `field_order` | Array of field names; controls layout order. |
| `widgets` | Per-field widget hint (e.g. `textarea`, `select`, `date`). |
| `columns` | Layout column count (1 or 2). |
| `submit_label` | Override on the submit button text. |

Anything else in `ui_hints` is ignored by the renderer. The schema is locked at request time; mutation creates a new row.

This is the universal HITL primitive. The four typed interrupts from ADR-020 (intake / prereq_fix / approval / replan_confirm) collapse into rows of this table — the distinction lives in the paired `tickets.payload` (per ADR-038), not in separate code paths.

### Primitive B — `ui_components` (the dynamic component registry)

A registry of TSX components that render inside a sandboxed iframe via `react-exe`.

```sql
CREATE TABLE ui_components (
  id              uuid PRIMARY KEY,
  slug            text NOT NULL,
  scope           text NOT NULL,    -- system | product | user
  product_slug    text,
  owner_user_id   uuid,
  version         int NOT NULL DEFAULT 1,
  code            text NOT NULL,    -- TSX source
  props_schema    jsonb NOT NULL,
  description     text,
  status          text NOT NULL,    -- draft | reviewed | published | deprecated
  created_by      text NOT NULL,    -- agent slug or user id
  created_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (slug, version)
);
```

Rendering: `react-exe` (https://github.com/vgulerianb/react-exe) in `sandbox: true` mode. Every component renders inside an iframe with:

- No `allow-same-origin`.
- No access to the parent DOM, parent `window`, parent cookies, or parent localStorage.
- Communication restricted to `postMessage` for callbacks declared in `props_schema`.
- No network egress except through a parent-side proxy that scopes calls to the agent's BYO key namespace.

There is no path to render an unsandboxed `ui_components` row. Bypassing the iframe is a review-blocker.

### Write gates per scope

| Scope | Who writes | Where | Gate |
|---|---|---|---|
| `system` | Human PR only | `system/ui/*.tsx` | Reviewed at PR; inserted at deploy. |
| `product` | Product bundle install | `products/<slug>/ui/*.tsx` | Reviewed by humans at install time (per ADR-038); inserted on `product.status = active`. |
| `user` | Sub-agent role `agent:ui-builder` only | DB via `db` tool | Status starts `draft`; cannot render in production until `published`. |

Promotion of a `user`-scope row from `draft` to `published` requires either (a) a human-approval ticket of type `enhancement`, or (b) a product-declared auto-promote rule (e.g. "trivial chart of own-product data, props_schema matches whitelist"). Auto-promote rules are declared in `products/<slug>/product.yaml` and are themselves human-reviewed at product install.

Other sub-agents (`agent:planner`, `agent:executor`, `agent:reviewer` per ADR-038) cannot insert into `ui_components`. The role check happens in the `db` tool's pre-write hook.

### What goes where

| Use case | Primitive |
|---|---|
| Collect resume file from user | A |
| Confirm a draft email | A |
| Choose between three plan options | A |
| Per-product dashboard with charts | B (scope=product) |
| Run-specific observability widget | B (scope=product) |
| Agent-built custom view of user's `ext_<product>` data | B (scope=user, draft) |
| Routine HITL form, any kind | A — never B |

A request that could plausibly fit either MUST default to A. Reaching for B requires a justification in the calling skill's emit comment.

## Alternatives considered

1. **One unified primitive.** Rejected. Forces all HITL traffic through a heavyweight sandbox or strips arbitrary-component capability entirely. Two threat models, two tables.
2. **Server-rendered HTML for HITL.** Rejected. We would lose schema-driven validation on the client and end up reimplementing react-jsonschema-form badly.
3. **Component registry in `npm`-shaped packages.** Rejected. Higher latency for product install, no clean per-user scope, and we already ship the `db` tool — TSX-as-text is the simpler primitive.
4. **`react-live` instead of `react-exe`.** Considered. `react-exe` ships sandbox-iframe mode out of the box; `react-live` does not. Going with `react-exe` for the sandbox guarantee.

## Consequences

- Two new tables: `human_input_request`, `ui_components`. Both written by the `db` tool (per ADR-036), but both are system tables, not under `ext_<product>`.
- The control plane (Next.js) has two render entry points: `/_hitl/<id>` for Primitive A, `/_ui/<slug>` for Primitive B.
- Langfuse traces (per ADR-028) attach `human_input_request_id` and `ui_component_id` to spans where applicable.
- The `agent:ui-builder` sub-agent slug exists specifically to own Primitive B writes. No other agent role can write the table.
- Iframe sandbox config is one place; if sandbox config drifts (e.g. someone adds `allow-same-origin` to debug), it breaks every component render at once. That's intentional — central sandbox config is a feature.

## Open questions

1. Auto-promote rule grammar. JSONLogic on `props_schema` is the leading candidate; deferred to first product needing it.
2. Versioning semantics for `ui_components`. The schema has `version` but no explicit "current" pointer; convention so far is "max version with status='published' wins." May need an explicit `current_version_id` once we have promotion churn.
3. Component dependency model. `react-exe` accepts a context with available imports; v3 ships a fixed allow-list (React, recharts, simple data-fetch helper bound to the run's Postgres view). Expansion is a gated change.

## References

- ADR-035 — v3 master.
- ADR-036 — system db tool (writes both tables).
- ADR-038 — product bundle layout and `agent:ui-builder` sub-agent.
- react-exe: https://github.com/vgulerianb/react-exe (sandbox iframe runtime).
- react-jsonschema-form: https://github.com/rjsf-team/react-jsonschema-form.
