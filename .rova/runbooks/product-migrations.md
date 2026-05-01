# Runbook — product-migrations

## When to use this runbook

Any task that needs to apply per-product SQL migrations from
`products/<slug>/migrations/`. `task_kind: product-migrations`.

This is distinct from the canonical Supabase migrations under
`supabase/migrations/` which flow through `make migrate`. Per-product
migrations live alongside their product so a `products/<slug>/` drop is
self-contained.

## Convention

```
products/
  <slug>/
    migrations/
      001_init.sql          # CREATE SCHEMA IF NOT EXISTS ext_<slug>; ...
      002_<feature>.sql     # additional tables / indexes / columns
```

Every file:
- Uses `CREATE ... IF NOT EXISTS` and `ALTER ... IF NOT EXISTS` so re-runs
  are idempotent.
- Owns exactly the `ext_<slug>` schema. No reaching into `public.*`.
- Includes RLS `ENABLE ROW LEVEL SECURITY` + user-isolation policies on
  user-scoped tables. Service-role inserts bypass RLS by design.
- Grants USAGE + ALL on the schema to `postgres, service_role` (and
  `authenticated` for SELECT-able schemas).

## Known good path

`scripts/apply-product-migrations.sh <slug>` iterates every
`products/<slug>/migrations/*.sql` in lexicographic order and applies via
`psql -v ON_ERROR_STOP=1`. Without `<slug>` it iterates every product.

`SUPABASE_DATABASE_URL` must point at the target DB (cloud or local).
For cloud, ensure the session pooler port `:5432` (not `:6543`) — see
`migration-apply.md`.

## Known failure modes & fixes

- **`"ext_<slug>"` schema not exposed via PostgREST.** New schemas need
  to be added to the project's `db_schema` config via the Supabase
  Management API (PATCH `/v1/projects/<ref>/postgrest`). Without it,
  `@supabase/supabase-js` can't `.schema('ext_career_ops').from(...)`.
  See `server-start.md` § Cloud Supabase wiring.

- **`gen_random_uuid()` not found** — pgcrypto extension. The cloud
  Supabase project has it; verify with `SELECT extname FROM
  pg_extension`.

- **Bucket for `system.blobs` doesn't exist.** Storage uploads fail with
  `Bucket not found` if the bucket `system.blobs.BLOB_BUCKET` points at
  hasn't been created on the project. As of Slice 1d the default is
  `resumes` (already exists on the cloud project; private/RLS-gated).
  Per-product isolation is by path prefix (`<product.slug>/...`), not by
  bucket. If you change `BLOB_BUCKET`, create the bucket via Supabase
  Studio → Storage OR Management API first — runtime never creates
  buckets.

## Last updated

2026-05-02 — Slice 1d (BLOB_BUCKET flipped from `rova-products` →
`resumes`; the latter already exists on cloud and path-prefixing
isolates products)
