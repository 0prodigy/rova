# Runbook — reembed-memory

## When to use this runbook

Any task that needs to backfill embeddings on `public.agent_memory_long`
rows that were inserted with `embedding IS NULL` via the no-embedding
fallback path. `task_kind: reembed-memory`.

## Why this exists

Slice 1c shipped `system.memory.record_learning` with a fallback: when
the embed call fails (Gemini key invalid, LiteLLM 5xx, transient
network), it still writes the learning row with `embedding=NULL` and
`meta.embed_error=<reason>` so the user's memory layer is not silently
lost. This runbook covers backfilling those rows once the upstream
cause is fixed.

## Known good path

```bash
# One-shot batch:
rova-agent/.venv/bin/python scripts/reembed-memory.py --batch 50

# Drain the whole backlog (loops until scanned=0):
rova-agent/.venv/bin/python scripts/reembed-memory.py --batch 50 --loop
```

Inputs the script reads from env (loaded from `.env` + `.env.local`):
- `SUPABASE_DATABASE_URL` — for `system.db.get_pool`.
- `LITELLM_BASE_URL` + `LITELLM_MASTER_KEY` — for the embed proxy call.
- `GEMINI_API_KEY` (configured upstream in LiteLLM, not read directly
  by this script).

Output is one JSON line per batch: `{"scanned": N, "embedded": M,
"skipped_errors": K, "batch": 50}`. In `--loop` mode the script also
prints a final `{"total": {...}}` summary.

## Known failure modes & fixes

- **Every row reports `skipped_errors` and `embedded=0`.** The Gemini
  API key (or whatever provider LiteLLM routes embeddings to) is still
  invalid or rate-limited. Re-check `litellm.LiteLLM_SpendLogs` for the
  embed model — if 401/429s in the last 10 min, fix the upstream cause
  before re-running. Do not retry-loop the script blindly; you'll just
  burn API attempts.

- **`embed.computed` log + still no row updated.** Check that the
  `meta` JSONB on the row actually contains the `embed_error` key — the
  WHERE clause in `reembed_batch` requires `meta ? 'embed_error'`. If a
  row was inserted with NULL embedding by some other path (no fallback
  path in code today, but possible), it won't match. Surface and fix
  the writer, don't relax the WHERE clause.

- **`UPDATE ... SET embedding = $2::vector` errors with cast failure.**
  Inspect the embed return shape — it must be a list of floats of
  length 768 (Gemini gemini-embedding-001 with outputDimensionality=768).
  The script formats as the
  pgvector text repr `[f1,f2,...]`; if `embed()` ever returns a
  different dim or a non-numeric the cast fails fast. Don't paper over
  it, fix `embed()` or its config.

- **Script hangs.** Likely the asyncpg pool can't reach Supabase
  (DSN port flip — should be `:5432` per `server-start.md`). Check
  `SUPABASE_DATABASE_URL` ends in `:5432/postgres`, not `:6543`.

- **Smoke-test contamination.** If you smoke-test `reembed_batch` with
  a monkeypatched embed against the cloud DB, the WHERE clause in the
  job will match every NULL-embedding row that has `meta.embed_error`
  set — including any real learning rows from prior slices. Either
  scope your test row with a marker (insert with
  `meta.smoke=true` and SELECT on that key only), OR be ready to
  revert the touched real rows back to NULL embedding + their original
  embed_error tag (e.g. by signature-matching the fake vector). Don't
  loosen the production WHERE clause to dodge this.

## Last updated

2026-05-02 — Slice 1d follow-up: drained the backlog for the first time
against a live Gemini API key.

Pre-state (gathered before run):
```
SELECT meta->>'product', COUNT(*)
  FROM public.agent_memory_long
 WHERE embedding IS NULL AND meta ? 'embed_error'
 GROUP BY 1;
-- career-ops  | 2
-- seo-auditor | 1
```

Run:
```
$ rova-agent/.venv/bin/python scripts/reembed-memory.py --batch 50 --loop
{"scanned": 3, "embedded": 3, "skipped_errors": 0, "batch": 50}
{"scanned": 0, "embedded": 0, "skipped_errors": 0, "batch": 50}
{"total": {"scanned": 3, "embedded": 3, "skipped_errors": 0}}
```

Post-state: both products have embedded rows, zero NULL-embedding rows
remain, zero rows still carry meta.embed_error.

Model in effect: `gemini-embedding-001` at `outputDimensionality=768`
(see Slice 1d follow-up commit `phase-1-slice-1d-followup: switch
embedding model to gemini-embedding-001 (768-dim)`). Script + inner
`reembed_batch(...)` were unchanged this run — the Slice 1d scaffolding
worked end-to-end on first invocation against the real provider. No fix
applied; the only prereq was the upstream embed model + key rotation.

2026-05-02 — Slice 1d (initial scaffolding; Gemini key still invalid that
slice, so the script's loop-against-real-API run was deferred until key
rotation). Drained one slice later (above).
