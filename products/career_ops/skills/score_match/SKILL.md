---
slug: score-match
inputs:
  - run_id: uuid               # public.agent_runs.id
  - user_id: uuid              # public.profiles.id
  - career_ops_run_id: uuid    # ext_career_ops.runs.id
  - resume_profile: jsonb      # ResumeProfile (from resume-parse)
  - job_ids?: list[uuid]       # subset; default = every job in the run
outputs:
  - matches_count: int
  - mean_score: float
---

# score-match

For each job in `ext_career_ops.runs.<run_id>.jobs`, ask the LLM
(rova-exec) to score the resume vs the JD on a 0–100 scale + a short
markdown rationale. Persist to `ext_career_ops.matches`.
