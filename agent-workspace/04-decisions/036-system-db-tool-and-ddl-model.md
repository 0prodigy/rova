# ADR-036 — System DB tool and agent-DDL model

**Status:** DRAFT — pending vision sign-off (2026-05-01).
**Owner:** rova-planner.
**Supersedes:** none. Extends ADR-035 §DDL summary.
**Depends on:** ADR-026 (memory schema), ADR-027 (skill registry), ADR-035 (v3 master).

## Context

The v3 thesis (ADR-035) gives the agent a `db` tool that runs DDL and DML against the same Postgres the control plane uses. Without scoping, an agent that decides to "just add a column" can corrupt billing, auth, observability, or memory. The risk surface is the largest single decision in v3, and a permissive default loses the platform.

Single-tenant per Rova instance means we do not need RLS to separate users from each other on agent-owned tables. We need to separate **agent-owned namespaces from system-owned namespaces** at the schema level, and to gate the destructive subset of DDL behind a human-approval ticket.

## Decision

The `db` tool exposes one entry point per statement, parses every statement with an AST-level allow/deny policy, executes inside a per-product schema, and writes an append-only audit row for every accepted statement. There is no rollback primitive. A revert is a new DDL ticket.

### Schema isolation

Every product owns one schema named `ext_<product_slug>`, created at install time. Agent DDL targets that schema by default; cross-schema targets are denied unless raised as an `enhancement` ticket.

Denylisted schemas (cannot be touched by the agent under any path):

```
public, auth, storage, langfuse, langgraph, pg_*, information_schema,
realtime, extensions, vault, graphql, graphql_public
```

The denylist is enforced at parse time on the schema-qualified target of every DDL/DML node, before execution. Statements that omit a schema qualifier are rewritten to target `ext_<product>` based on the calling skill's product binding; if no product binding exists, the call is rejected.

### AST-parsed policy

Statements pass through `pglast` (Python wrapper around libpg_query). Regex-based scanners are explicitly out — they fail on quoted identifiers, comment injection, and DO blocks.

License flag: `pglast` is GPL-3.0+. For closed-source distribution this is incompatible with the rest of the stack. Open question carried forward: either accept a GPL boundary by isolating `pglast` in a sidecar process with a JSON RPC interface, or replace `pglast` with an in-tree CFFI wrapper around libpg_query (BSD). Decision pending license review.

### Allowed surface (auto-approved)

| Statement class | Constraint |
|---|---|
| `CREATE TABLE` | `IF NOT EXISTS` only when caller is non-privileged. New table lands in `ext_<product>`. |
| `ALTER TABLE ADD COLUMN` | NULLable only. NOT NULL adds without DEFAULT are gated. |
| `CREATE INDEX [CONCURRENTLY]` | Allowed; `CONCURRENTLY` preferred outside transactions. |
| `INSERT`, `UPDATE`, `DELETE` | `WHERE` clause required on UPDATE/DELETE. Unbounded TRUNCATE is gated. |

### Gated surface (raises an `enhancement` ticket)

| Statement class | Reason |
|---|---|
| `DROP TABLE`, `DROP COLUMN` | Data loss. |
| `TRUNCATE` | Data loss. |
| `ALTER COLUMN TYPE` | Cast risk + table rewrite. |
| `NOT NULL` add without `DEFAULT` | Existing-row backfill risk. |
| Cross-schema DDL | Outside product namespace. |
| Large-row DML | Statement estimator (planner row estimate) above product threshold. |
| `CREATE EXTENSION` | Always denied. Belongs in baked migrations. |

A gated statement does not execute. The tool returns an `enhancement` ticket id; the run pauses on `awaiting_input` if the calling skill requires the change to proceed.

### Audit and forward-only

Every accepted statement writes one row to `agent_ddl_log`:

```sql
CREATE TABLE agent_ddl_log (
  id              uuid PRIMARY KEY,
  run_id          uuid NOT NULL,
  ticket_id       uuid NOT NULL,
  product_slug    text NOT NULL,
  skill_slug      text NOT NULL,
  agent_slug      text NOT NULL,
  statement       text NOT NULL,
  parsed_kind     text NOT NULL,    -- e.g. 'create_table', 'add_column'
  schema_before   text,             -- pg_dump --schema-only of target schema, pre
  schema_after    text,             -- post
  executed_at     timestamptz NOT NULL DEFAULT now()
);
```

Snapshots are stored as text and gzipped externally if size warrants. There is no `revert(ddl_id)` API. To undo an agent-applied change, the agent (or a human) raises a new ticket whose payload is the inverse statement; that ticket flows through the same gate.

### Promotion path

Agent-DDL'd tables live in `ext_<product>`. When a table proves valuable (used by ≥1 published skill, ≥N rows over a window, no schema churn for M days), a human writes a baked migration in `products/<slug>/migrations/NNN_*.sql` that recreates the table in the product's owned namespace, copies data, and drops the `ext_<product>` shadow. After the baked migration lands, further DDL on that table is gated regardless of statement class — the agent now owns columns, not the table.

### Concurrency

Two agents cannot DDL the same `(schema, table)` simultaneously. The tool acquires `pg_advisory_xact_lock(hashtextextended(schema_oid::text || table_name, 0))` with a 5s timeout. On conflict, the second statement returns a `loser` outcome. The calling skill emits a ticket-state change to `loop_stuck` candidate; the loop-stuck detector (per ADR-035 §D7) decides whether to re-ticket or escalate.

### Failure mode for table conflicts

`CREATE TABLE IF NOT EXISTS` succeeds silently on collision but does not validate that the existing table matches the agent's expected shape. The tool, on `IF NOT EXISTS` short-circuit, runs a column-set diff between the requested DDL and the live table. On mismatch, the tool emits an `enhancement` ticket titled "schema collision in `ext_<product>.<table>`" with the diff in the payload. The agent does not silently adapt to a foreign shape.

## Alternatives considered

1. **Row-level security per agent.** Rejected. Single-tenant means the privacy boundary is the product, not the user. RLS adds complexity without buying isolation we need.
2. **Regex statement scanner.** Rejected. Cannot reason about quoted identifiers, DO blocks, function bodies, or `CREATE FUNCTION` with embedded DDL.
3. **DDL behind PR-only flow.** Rejected. The point of v3 is the agent earns its own data shape. PR-gating every column add destroys throughput; gating the destructive subset is the right cut.
4. **Per-table rollback via `pg_dump`-and-restore.** Rejected. Restoration crosses tenant data invariants and is impossible to make safe automatically. Forward-only is the simpler, safer model.

## Consequences

- One new schema per product on install. The product registry (ADR-038) owns lifecycle.
- One new table: `agent_ddl_log`. Service-role write only.
- The `db` tool is a system tool, not a product tool. It lives at `rova-agent/src/rova_agent/tools/system/db.py` and is registered before any product loads.
- The `enhancement` ticket type (per ADR-038 §ticket model) is the universal escape hatch for gated statements.
- An agent that needs `CREATE EXTENSION` cannot get it without a human PR — this is intended.
- Loop-stuck detector watches DDL retry storms specifically: ≥3 `loser` outcomes on the same `(schema, table)` within 10 ticks promotes to a `loop_stuck` ticket.

## Open questions

1. `pglast` GPL-3.0 license boundary vs the rest of the stack. Sidecar isolation or in-tree libpg_query CFFI wrapper. Decision required before pinning.
2. Threshold for "large-row DML" — fixed row count, or percentage of relation? Default 100k rows pending product feedback.
3. Snapshot storage cost at scale (every accepted DDL writes two `pg_dump --schema-only` blobs). May warrant moving to object storage with a pointer in `agent_ddl_log` if `ext_<product>` grows past a few hundred objects.

## References

- ADR-035 — v3 master (Paperclip-shape pivot).
- ADR-027 — skill registry; skills bind to products and inherit product namespace.
- ADR-038 — product bundle and ticket model.
- libpg_query: https://github.com/pganalyze/libpg_query (BSD).
- pglast: https://github.com/lelit/pglast (GPL-3.0+).
