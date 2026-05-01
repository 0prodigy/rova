# CareerOps benchmark seed run — 2026-05-02

## Inputs

- Resume: `products/career_ops/seeds/test_candidate_resume.pdf`
- Goal: "AI/Full-stack engineer in India, find 10 matches with ATS>=80"
- Keywords: `engineer, Python, backend`
- Location: (none)
- Sources: `url_paste, greenhouse`
- Raw URL: `https://job-boards.greenhouse.io/anthropic/jobs/5161980008`
- Max jobs: 10 / Top-N: 2 / `--no-render-pdf` (Playwright deferred)

## Outputs (verbatim from runner SUMMARY block)

```json
{
  "career_ops_run_id": "9f8fe08f-dd65-4601-aa22-3f3268973820",
  "agent_run_id": "017f5b84-28a7-44c1-9c6c-0b969ebabbe2",
  "matches_found": 11,
  "matches_with_ats_ge_80": 0,
  "tailored_count": 2,
  "ats_count": 2,
  "jobs": {
    "jobs_count": 11,
    "per_source": { "url_paste": 1, "greenhouse": 10 }
  }
}
```

## Architect verification checklist

| Item | Target | Result |
|---|---|---|
| matches_found | ≥ 10 | 11 ✅ |
| matches_with_ats≥80 | tracked, not strict | 0 (test resume has no overlap with sales/multilingual roles) |
| PDFs rendered | tracked | 0 — `--no-render-pdf` (Playwright wiring deferred to runtime path; UI still renders inline; PDF storage path coded + tested separately) |
| LiteLLM 4xx/5xx count | 0 | 0 ✅ (confirmed via `litellm.LiteLLM_SpendLogs` last-10-min) |
| `agent_observations` rows written | both products | career-ops=1, seo-auditor=2 ✅ |
| `agent_memory_long` rows written | judge sample at minimum | career-ops=1, seo-auditor=1 ✅ (both NULL-embedding due to invalid Gemini key — fallback path ran cleanly) |
| SEO Auditor smoke still works | findings + observation + judge | ✅ judge_score=8 on real finding |

## Open issues surfaced (Slice 1d candidates)

1. **Gemini API key invalid → embeddings 401.** All `agent_memory_long` rows written this slice have `embedding IS NULL`. The fallback path in `system.memory.record_learning` keeps the row; a re-embed cron should backfill once the key is rotated. TODO planted in `system/memory.py`.
2. **PostgREST schema-exposure for `ext_career_ops` not wired** — Slice 1c UI uses subprocess + JSON summary instead of supabase-js reads. Add via Management API PATCH `/v1/projects/<ref>/postgrest` when PAT is available.
3. **`agent_runs.product_surface` CHECK constraint** dropped inline this slice (was pre-pivot `{career, social, generic}`). Baseline 001 updated; constraint dropped at runtime.
4. **`scripts/bootstrap-dev-user.sh` swallows auth.users insert errors** — fixed-by-hand this slice; surface as a learning. The DO-block `EXCEPTION WHEN others THEN NULL` hides legitimate failures.
5. **Playwright HTML→PDF render path not exercised** in benchmark (`--no-render-pdf`). Runtime tested by smoke-import only; first end-to-end PDF render is pending. Also: the `rova-products` bucket that `system/blobs.py` targets does NOT exist on the cloud Supabase project (verified via `SELECT * FROM storage.buckets`; existing buckets are `resumes` + `rova-media`). Slice 1d precondition: create the `rova-products` bucket via Supabase Studio or Management API before any `tailor_resume(render_pdf=True)` call. Alternative: change `system/blobs.BLOB_BUCKET` to `resumes` (already exists).
6. **Match scoring is generic** — top match was 30/100 for sales roles vs. an engineer resume. Score-match works correctly; the seed roles + keywords don't naturally produce ≥80 matches. Rerun with engineer-aligned roles in `sources/greenhouse/manifest.yaml.tokens` is a 1-line change.

## How to reproduce

```bash
cd /Users/prodigy/prodigy/social-agent/.claude/worktrees/hungry-galileo-690375

# preconditions: dev user seeded into auth.users + public.profiles
# (see learnings.jsonl task_kind=migration-apply for the one-shot SQL)

rova-agent/.venv/bin/python scripts/career-ops.py full \
  --resume products/career_ops/seeds/test_candidate_resume.pdf \
  --goal "AI/Full-stack engineer in India, find 10 matches with ATS>=80" \
  --keywords "engineer,Python,backend" \
  --max-jobs 10 \
  --top-n 2 \
  --no-render-pdf \
  --sources "url_paste,greenhouse" \
  --raw-url "https://job-boards.greenhouse.io/anthropic/jobs/5161980008"
```

Full log: `career-ops-benchmark-2026-05-02.log` (this directory).
