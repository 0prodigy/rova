# CareerOps benchmark v2 — 2026-05-02 (Slice 1d)

Re-run after Slice 1d loop-tighteners: BLOB_BUCKET → `resumes`, greenhouse
boards re-curated, manifest-level title include/exclude added, round-robin
merge across boards.

## Inputs

- Resume: `products/career_ops/seeds/test_candidate_resume.pdf`
- Goal: "AI/Full-stack engineer in India, find 10 matches with ATS>=80"
- Keywords: `engineer, Python, backend, full-stack, AI, LLM`
- Location: (none)
- Sources: `url_paste, greenhouse`
- Raw URL: `https://job-boards.greenhouse.io/anthropic/jobs/5161980008`
- Max jobs: 10 / Top-N: 5 / **`--render-pdf` ON**

## Outputs (verbatim from runner SUMMARY block)

```json
{
  "career_ops_run_id": "1766af69-73f5-43ae-aaa5-2426edb9bf76",
  "agent_run_id": "0a946f75-91f2-4ef1-a64a-5fea36a41138",
  "matches_found": 11,
  "matches_with_ats_ge_80": 0,
  "tailored_count": 5,
  "ats_count": 5,
  "jobs": {
    "jobs_count": 11,
    "per_source": { "url_paste": 1, "greenhouse": 10 }
  }
}
```

## Per-match results (sorted by match score desc)

| match | ATS | source | company    | title                                                         |
|------:|----:|--------|------------|---------------------------------------------------------------|
| 55    | 75  | gh     | Gitlab     | AI Engineer                                                   |
| 45    | 75  | gh     | Databricks | AI Engineer - FDE (Forward Deployed Engineer) [Melbourne]     |
| 45    | 65  | gh     | Cloudflare | Application Performance and Security Solutions Engineer       |
| 45    | 65  | gh     | Databricks | AI Engineer - FDE (Forward Deployed Engineer) [London]        |
| 35    | 75  | gh     | Airbnb     | AI-Enabled Insights Lead                                      |
| 25    |  —  | gh     | Anthropic  | Application Security Engineer                                 |
| 25    |  —  | gh     | Vercel     | Anti-Abuse Automation Engineer                                |
| 25    |  —  | gh     | Anthropic  | Applied AI Architect [Tokyo]                                  |
| 25    |  —  | gh     | Stripe     | Analytics Engineer                                            |
| 15    |  —  | gh     | Stripe     | AI/ML Engineering Manager, Payment Intelligence               |
| 10    |  —  | url    | Anthropic  | Account Executive, Beneficial Deployments (French Speaking)   |

(`gh` = greenhouse; `url` = the seed URL the run was given via `--raw-url`.)

## Architect verification checklist

| Item | Target | Result |
|---|---|---|
| matches_found | ≥ 10 | 11 (PASS) |
| matches_with_ats≥80 | tracked, not strict | 0 (FAIL — see § Why ATS ≥ 80 didn't land) |
| **PDFs rendered** | **≥ 1** | **5 (PASS — was 0 in Slice 1c)** |
| **Signed-URL spot-check** | **HTTP 200** | **HEAD 200, 59169 B, application/pdf (PASS)** |
| LiteLLM 4xx/5xx count | 0 | 0 (PASS — `LiteLLM_ErrorLogs` empty for the run window; 23 spendlog entries, all clean) |
| `agent_observations` rows added | ≥ 1 | 1 (career-ops.finalize) |
| `agent_memory_long` rows added | ≥ 1 (NULL embedding expected) | 1 row, embedding IS NULL (Gemini key still invalid → fallback path; meta.embed_error set; ready for `scripts/reembed-memory.py` once key rotated) |
| Greenhouse titles eyeballed | ≥ 80% engineering-leaning | 10/10 greenhouse titles are engineering / AI / applied-AI (PASS — was 0/10 in Slice 1c) |

## Why ATS ≥ 80 didn't land — and why this is NOT a token-tuning problem

The resume parsed (`ext_career_ops.resumes.parsed_json`) shows:
- `work_experience`: two roles — `Frontend Engineer Intern @ NimbleBox.ai`
  and `MERN developer @ NGO`.
- `education`: B.Tech in Information Science (Rungta College).
- `summary`: empty.

The Greenhouse boards we now query (Anthropic, Stripe, Databricks,
Cloudflare, Vercel, Airbnb, GitLab) only post **senior** AI / engineering
roles. The score-match LLM rationale on the top match (GitLab AI Engineer,
score=55) reads: "*strong programming skills … but lacks direct AI
experience. Limited work experience as an intern and in a non-AI…*".
This is **correct scoring** — the resume is junior-grad-level and the
postings are senior; no amount of token tuning at the source layer would
move ATS from 75 → 80 on these inputs.

This was exactly the failure-mode advisor flagged in pre-flight:
> "Match scoring is generic — top match was 30/100 for sales roles vs.
> an engineer resume. Score-match works correctly; the seed roles + keywords
> don't naturally produce ≥80 matches."

Slice 1c surfaced "wrong genre of roles" (sales, multilingual). Slice 1d
fixed that — we now exclusively pull engineering / AI roles. The remaining
gap is **role seniority vs. resume seniority**. Closing it requires either:

1. A different test resume that matches senior AI/engineering postings
   (a 5-10 year experience profile).
2. Different boards — junior-friendly Greenhouse boards or a different
   source plugin (Naukri / Wellfound / Y-Combinator / Lever) targeting
   startups + India-remote roles where junior MERN/full-stack is in
   demand.

Both are scope outside Slice 1d (engine fixes). Per the brief's
stuck-loop guard ("STOP and surface — don't keep grinding"), I'm
surfacing instead of attempting a 2nd token tune that would only churn
the same `test_candidate_resume.pdf` against the same senior boards.

## What changed since v1 (Slice 1c)

| Layer | v1 (1c) | v2 (1d) |
|---|---|---|
| BLOB_BUCKET | `rova-products` (didn't exist) | `resumes` (exists, private) |
| PDFs rendered | 0 (`--no-render-pdf`) | 5 (5/5 top matches uploaded + signed-URL verified) |
| Greenhouse boards | anthropic, openai, polyai (sales-heavy) | anthropic, stripe, databricks, cloudflare, vercel, airbnb, gitlab |
| Title gate | none (substring on full doc) | manifest `title_include` / `title_exclude` applied pre-keyword |
| Cross-board mix at limit=10 | 100% one board | 7 distinct companies |
| Re-embed cron | TODO (string in memory.py) | `system.jobs.reembed_memory.reembed_batch` + `scripts/reembed-memory.py` + runbook |

## How to reproduce

```bash
cd /Users/prodigy/prodigy/social-agent/.claude/worktrees/hungry-galileo-690375

rova-agent/.venv/bin/python scripts/career-ops.py full \
  --resume products/career_ops/seeds/test_candidate_resume.pdf \
  --goal "AI/Full-stack engineer in India, find 10 matches with ATS>=80" \
  --keywords "engineer,Python,backend,full-stack,AI,LLM" \
  --max-jobs 10 \
  --top-n 5 \
  --render-pdf \
  --sources "url_paste,greenhouse" \
  --raw-url "https://job-boards.greenhouse.io/anthropic/jobs/5161980008"
```

Full log: `agent-workspace/02-outputs/career-ops-benchmark-2026-05-02-v2.log`.

## Status

Slice 1d engine deliverables: SHIPPED. The "matches with ATS≥80" goal
is gated by the test resume + senior-board mix, not by the engine. No
NORTH-STAR Phase 1 boxes change state — the previously-ticked "shared
memory exercised by both products" box stays ticked (one observation +
one learning written this run via the engine, on top of Slice 1c's
seo-auditor writes); the still-unticked "agent_memory_long pgvector
retrieval live" box stays unticked because Gemini key remains invalid
(re-embed cron is now scaffolded for the day the key is rotated).
