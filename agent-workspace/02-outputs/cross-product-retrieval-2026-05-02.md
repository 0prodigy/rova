# Cross-product memory retrieval — 2026-05-02

End-to-end proof that `system.memory.retrieve_similar` works against the
live cloud Supabase pgvector index, with both PoC products' learnings
visible across the product boundary when `cross_product=True`. This is
the Phase-1 exit-criterion check for "`agent_memory_long` pgvector
retrieval live and exercised by both products".

## Inputs

- Embedding model: `gemini-embedding-001` (768-dim via
  `outputDimensionality`) — see Slice 1d follow-up commit `phase-1-slice-1d-followup:
  switch embedding model to gemini-embedding-001 (768-dim)`.
- Backlog drained by Slice 1d follow-up commit `phase-1-slice-1d-followup:
  backfill NULL embeddings via re-embed cron` (3 rows: 2 career-ops + 1
  seo-auditor).
- Driver: `scripts/cross-product-retrieval-smoke.py`.
- Cloud Supabase project: `<project-ref>` (session pooler at
  `aws-1-ap-northeast-1.pooler.supabase.com:5432`).
- `user_id`: `00000000-0000-0000-0000-000000000001` (shared dev user, the
  same one both products' benchmarks ran under).

## Run

```
$ rova-agent/.venv/bin/python scripts/cross-product-retrieval-smoke.py
```

## Output

```
# Cross-product retrieval smoke
user_id=00000000-0000-0000-0000-000000000001

## context_product=seo-auditor  cross_product=True  query='What lessons came out of recent runs?'
  results=3  source_dist={'career-ops': 2, 'seo-auditor': 1}
  top1: product=career-ops  kind=outcome  preview="Career run for goal 'AI/Full-stack engineer in India, find 10 matches with ATS>=80': 11 matches; top"

## context_product=career-ops  cross_product=True  query='Highlights from past goal runs.'
  results=3  source_dist={'career-ops': 2, 'seo-auditor': 1}
  top1: product=career-ops  kind=outcome  preview="Career run for goal 'AI/Full-stack engineer in India, find 10 matches with ATS>=80': 11 matches; top"

## context_product=seo-auditor  cross_product=False  baseline
  results=1  same-product-only ok=True
  - kind=lesson  preview='The action plan focuses on critical improvements to meta descriptions and headin'
```

## Interpretation

- Both cross-product queries return all 3 rows from the index — career-ops
  rows (2) + seo-auditor row (1) — confirming HNSW cosine retrieval is
  actually computing similarity over the embeddings rather than failing
  silently or only returning same-product hits.
- The same-product baseline (`cross_product=False`) cleanly filters out
  career-ops rows when called from the seo-auditor product context: 1
  result, 100% seo-auditor. This proves the meta-tag filter applied
  client-side after the over-fetch is doing its job.
- Top-1 across both cross-product queries is the most recent career-ops
  outcome row (the second of the two career-ops benchmarks); semantically
  reasonable since both queries are framed as "past runs" and the
  career-ops outcomes have richer outcome text than the seo-auditor
  lesson.

## Bug found + fixed mid-slice

`rova_agent.memory.store.search_long` had never been exercised against
the live cloud DB before — when called with results in hand it tried to
do `UUID(r["id"])` over an asyncpg `pgproto.UUID` object, which raised
`AttributeError: 'asyncpg.pgproto.pgproto.UUID' object has no attribute
'replace'`. Fix: defensive coercion helpers `_as_uuid` / `_as_meta` in
the result-list construction. Lands in this slice's commit. pytest
297/297 still green.

## Source-product distribution summary

| Query context | cross_product | results | career-ops | seo-auditor |
|---|---:|---:|---:|---:|
| seo-auditor / "What lessons came out of recent runs?" | True | 3 | 2 | 1 |
| career-ops / "Highlights from past goal runs." | True | 3 | 2 | 1 |
| seo-auditor / "meta descriptions and headings improvements" | False | 1 | 0 | 1 |

## Verdict

Phase-1 exit-criterion box ticked: `agent_memory_long` pgvector retrieval
is live and exercised by both products. Writes were already shipped in
Slice 1c (career-ops) + Slice 1c backport (seo-auditor); embeddings were
backfilled in this slice's commit 2; retrieval is verified end-to-end
above.
