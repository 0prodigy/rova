# ADR-038 — Product bundle, ticket model, and BYO-agent contract

**Status:** DRAFT — pending vision sign-off (2026-05-01).
**Owner:** rova-planner.
**Depends on:** ADR-027 (skill registry), ADR-035 (v3 master), ADR-036 (db tool), ADR-037 (UI primitives).

## Context

v3 fixes three primitives that ADR-020/v2 left implicit:

1. **The Engine protocol.** ADR-020 referenced `rova-agent/src/rova_agent/engine/protocol.py` but the file never existed. Without it, "Rova as a portable agent" stays aspirational and Paperclip-style BYO-agent hosting is closed off.
2. **The product bundle layout.** ~10 products end-state, each shipping skills + tools + UI + migrations. Without a fixed layout the registry, install lifecycle, and uninstall semantics drift per product.
3. **The ticket model.** v2 had `agent_runs` + four typed interrupts + `approval_queue`. v3 collapses everything to a generic ticket with a small type enum. Every primitive (HITL, DDL gate, loop-stuck, observation) becomes a row.

This ADR specifies all three because they share the same substrate and same install/uninstall surface.

## Decision

### A. The Engine protocol (BYO-agent contract)

Lives at `rova-agent/src/rova_agent/engine/protocol.py`. No LangGraph types in the surface, no Inngest types in the surface. The orchestrator persists the opaque snapshot blob and replays via `tick`/`resume`.

```python
from typing import Literal, Protocol, TypedDict
from enum import Enum

class EngineEvent(TypedDict):
    run_id: str
    ts: str  # ISO-8601
    kind: Literal[
        "thought", "action", "outcome",
        "ticket_created", "ticket_state_changed",
        "human_input_requested",
        "loop_stuck", "done", "failed",
    ]
    payload: dict  # opaque to orchestrator

class NextAction(Enum):
    SLEEPING = "sleeping"           # call back at next heartbeat
    AWAITING_INPUT = "awaiting_input"
    DONE = "done"
    FAILED = "failed"

class Engine(Protocol):
    def start(self, goal_text: str, context: dict) -> str: ...
    def tick(self, run_id: str, payload: dict | None = None) -> tuple[list[EngineEvent], NextAction]: ...
    def resume(self, run_id: str, human_input: dict) -> tuple[list[EngineEvent], NextAction]: ...
    def pause(self, run_id: str) -> None: ...
    def cancel(self, run_id: str) -> None: ...
    def snapshot(self, run_id: str) -> dict: ...  # opaque, persistable
```

The Rova-native engine implementation wraps LangGraph (per ADR-020 amended). A Paperclip-hosted `RovaEngine` adapter is a separate package that exposes the same protocol over the wire — Rova as a hireable agent. No engine-specific types leak above this protocol.

### B. Product bundle layout

```
products/<product_slug>/
  product.yaml              # name, slug, version, description, depends_on, system_rules_append
  rules.md                  # appended to system/rules.md when product is active
  skills/
    <skill_slug>/
      SKILL.md              # frontmatter per ADR-027
      skill.py              # def run(inputs: dict) -> dict
      resources/*.md
      tests/*.py
  tools/
    *.py                    # @tool-decorated Python modules
  scripts/
    install.py              # one-shot setup
    uninstall.py            # one-shot teardown
  ui/
    *.tsx                   # source; inserted into ui_components scope=product
  migrations/
    NNN_*.sql               # baked tables (NOT agent-DDL'd)
  seeds/
    *.sql or *.json
```

`product.yaml` minimum fields:

```yaml
name: Goalrunner
slug: goalrunner
version: 1.0.0
description: Capability-free job-search and interview-call goal product.
depends_on: []                # other product slugs
system_rules_append: rules.md # path relative to bundle root, optional
auto_promote_rules:           # for ui_components scope=user (per ADR-037)
  - widget: own_product_chart
    props_schema_match: ...
```

#### Install lifecycle

1. **File drop** — bundle directory placed under `products/<slug>/`.
2. **Registry** — `product.yaml` parsed; row inserted in `products` table with `status = installing`.
3. **Migrations** — `migrations/NNN_*.sql` applied in order, into the product's owned schema (not `ext_<slug>`). `ext_<slug>` schema is created here as the agent-DDL namespace.
4. **UI** — `ui/*.tsx` files read and inserted into `ui_components` with `scope = product`, `status = published` (humans reviewed at install).
5. **Skills** — `skills/<slug>/` indexed in the skill registry per ADR-027.
6. **Tools** — `tools/*.py` modules imported and registered with the tool dispatcher.
7. **install.py** — runs once for setup actions that don't fit the above (seed data, third-party handshakes).
8. **Active** — `products.status = active`.

#### Uninstall lifecycle

`uninstall` is **archive, not drop**. Flips `products.status = archived`. Hides skills/tools/UI from agent retrieval and frontend rendering. Leaves `ext_<slug>` and the product's owned schema in place; user data is preserved.

Permanent removal — schema drop, file delete — is a separate human-approval ticket of type `enhancement` and runs `uninstall.py` only at that point.

### C. Ticket model (shared substrate)

```sql
CREATE TABLE tickets (
  id              uuid PRIMARY KEY,
  run_id          uuid NOT NULL,
  parent_id       uuid REFERENCES tickets(id),
  type            text NOT NULL,
  title           text NOT NULL,
  status          text NOT NULL,
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  result          jsonb,
  assignee        text,
  budget_usd_cap  numeric,
  budget_usd_used numeric NOT NULL DEFAULT 0,
  ticks_used      int NOT NULL DEFAULT 0,
  ticks_cap       int,
  priority        int NOT NULL DEFAULT 100,
  created_at      timestamptz NOT NULL DEFAULT now(),
  claimed_at      timestamptz,
  done_at         timestamptz
);
```

Status enum: `open | claimed | in_progress | blocked | done | cancelled | loop_stuck`.

Type taxonomy:

| Type | Meaning |
|---|---|
| `goal` | Top-level user goal. One per run, `parent_id IS NULL`. |
| `task` | Agent-decomposed unit of work; can spawn child tasks. |
| `human_input` | Paired 1:1 with a `human_input_request` row (per ADR-037). |
| `enhancement` | Agent wants a DDL gate cleared or a system change requiring approval. |
| `bug` | Agent caught itself in a bad state and is asking for repair. |
| `observation` | Append-only journal entry; no work, no claim. |
| `loop_stuck` | Emitted by the loop-stuck detector (per ADR-035 §D7). |

### D. Sub-agent slugs (system-fixed in v3)

Declared in `system/agents.yaml` next to `system/rules.md`. Each entry:

```yaml
- slug: agent:planner
  claims: [goal]
  budget_usd_default: 0.50
  ticks_cap_default: 50
  system_prompt: system/prompts/planner.md
```

Initial v3 set:

| Slug | Claims | Notes |
|---|---|---|
| `agent:planner` | `goal` | Decomposes the goal into `task` tickets. |
| `agent:executor` | `task` | Generic worker; runs skills against tools. |
| `agent:ui-builder` | `task` (subtype `ui`) | Only role allowed to write `ui_components` per ADR-037. |
| `agent:reviewer` | `enhancement`, `bug`, `loop_stuck` | Approves or repairs; can rewrite a failing skill. |

Product bundles do **not** add new agent slugs in v3. Bundles bring skills (work) and tools (capabilities), not workers. If a v3.1 product cannot fit the four slugs, the slug list is revisited globally — products do not fork the worker pool.

### E. Concurrency and claim semantics

A worker claims a ticket via `UPDATE tickets SET status = 'claimed', assignee = $slug, claimed_at = now() WHERE id = $id AND status = 'open' RETURNING *`. Conflicting claims lose the row and re-poll on the next heartbeat. No advisory lock is needed at the ticket level; the `WHERE status = 'open'` is the optimistic guard.

Budget caps enforce two ways: pre-flight check on every LLM call (per ADR-024 gateway), and post-tick reconciliation that flips `status = blocked` when `budget_usd_used >= budget_usd_cap`. A blocked ticket can be unblocked by a `human_input` ticket that raises the cap.

## Alternatives considered

1. **Per-product agent slugs.** Rejected for v3. Lets product authors invent worker pools; explodes the surface area for prompt-injection and loop-stuck detection.
2. **Inheritance chain on `tickets`.** Rejected. Type-per-table multiplies migrations; one wide table with a typed `payload` is the Paperclip pattern and matches our heartbeat model.
3. **`approval_queue` table separate from `tickets`.** Rejected. Two systems for the same shape (a thing waiting for a human) doubles the loop-stuck detector's responsibilities.
4. **Engine protocol with LangGraph types in the surface.** Rejected. Closes off Paperclip portability and binds every future engine to LangGraph internals.

## Consequences

- `agent_runs` (per ADR-028) keeps its observability columns but goal lifecycle moves into `tickets` with `type = goal`. The `wait_reason` enum drops in favour of an `awaiting_input` ticket.
- LangGraph stays as a checkpointer substrate (per amended ADR-020) but its node graph is implementation detail under the Engine protocol.
- Inngest stays as the heartbeat trigger; one durable function reads `tickets WHERE status IN ('open','claimed','in_progress')` per run and calls `engine.tick`.
- The four typed interrupts collapse into `human_input` tickets with payload variants. UI rendering follows ADR-037 Primitive A.
- Skill registry (ADR-027) gains a `product_slug` foreign-key column on install; user-scope skills still exist but cross-product retrieval respects bundle namespacing.

## Open questions

1. Whether `product.yaml.depends_on` performs install ordering only, or also runtime gate (cannot activate B if A is archived). Leaning toward both, deferred to first multi-bundle install.
2. Per-ticket `budget_usd_cap` inheritance from parent tickets. Default proposed: child inherits remaining parent budget proportional to estimated work; revisit after first real product.
3. The Paperclip-hosted `RovaEngine` adapter — is it shipped from this repo or from a Paperclip-side package? Defer until Paperclip integration is a concrete ticket.

## References

- ADR-027 — skill registry and SKILL.md format.
- ADR-035 — v3 master.
- ADR-036 — db tool and DDL audit.
- ADR-037 — UI and HITL primitives.
- Paperclip: https://paperclip.ing — pattern reference.
