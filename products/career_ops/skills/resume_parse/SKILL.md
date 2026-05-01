---
slug: resume-parse
inputs:
  - pdf_blob_path: text  # system.blobs key under career-ops/
  - resume_id?: uuid     # optional: existing row to update
  - run_id: uuid         # public.agent_runs.id
  - user_id: uuid        # public.profiles.id
outputs:
  - resume_id: uuid
  - parsed: jsonb        # ResumeProfile shape
---

# resume-parse

Extract text from the uploaded PDF (via pypdf) and ask the LLM (rova-exec)
to produce a structured `ResumeProfile`: name, contact, summary, skills,
work_experience, education, projects.

Persists `parsed_json` into `ext_career_ops.resumes`. If `resume_id` is
supplied, updates in place; otherwise inserts a new row. PDF bytes
themselves stay in Supabase Storage (the caller uploaded them via
`system.blobs.put` and provides the storage key).
