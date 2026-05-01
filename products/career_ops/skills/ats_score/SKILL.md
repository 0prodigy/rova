---
slug: ats-score
inputs:
  - run_id: uuid
  - user_id: uuid
  - match_id: uuid
outputs:
  - ats_score: int          # 0..100
  - rationale_md: str
---

# ats-score

Score the tailored resume's ATS-friendliness against the JD. We pull
the most-recent `ext_career_ops.tailored_resumes` row for the match,
hand resume markdown + JD to the LLM (rova-classify), and persist a
0..100 score + rationale to `ext_career_ops.ats_scores`.
