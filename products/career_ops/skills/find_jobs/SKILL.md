---
slug: find-jobs
inputs:
  - run_id: uuid                  # public.agent_runs.id
  - user_id: uuid                 # public.profiles.id
  - career_ops_run_id: uuid       # ext_career_ops.runs.id
  - keywords: list[str]
  - location?: str
  - seniority?: str
  - limit?: int                   # default 25
  - sources?: list[str]           # subset of discover('sources'); default = all
  - raw_url?: str                 # for url_paste
outputs:
  - jobs_count: int
  - per_source: dict[str, int]
---

# find-jobs

Discover the active job-source plugins under `products/career_ops/sources/`,
fan out a `SourceQuery` to each (skipping skeletons that raise
`SourceError(kind="not_implemented")`), de-dup by `(source_slug,
external_id)`, and write into `ext_career_ops.jobs` linked to the
`career_ops_run_id`.
