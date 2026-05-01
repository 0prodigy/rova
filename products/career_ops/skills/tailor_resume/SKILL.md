---
slug: tailor-resume
inputs:
  - run_id: uuid
  - user_id: uuid
  - match_id: uuid              # ext_career_ops.matches.id
  - resume_profile: jsonb       # ResumeProfile (from resume-parse)
  - render_pdf?: bool           # default true; renders via templates/resume.html
outputs:
  - tailored_resume_id: uuid
  - pdf_blob_path?: str         # populated when render_pdf=true
---

# tailor-resume

For a single match, ask the LLM (rova-plan) to rewrite the resume's
summary + selected work bullets to emphasise overlap with the JD.
Output is markdown (sections: Summary, Skills, Experience, Education).

If `render_pdf=true`, render the markdown into HTML using
`templates/resume.html` and produce a PDF via Playwright. Upload PDF to
`system.blobs` at `career-ops/tailored/<id>.pdf`.

Persists to `ext_career_ops.tailored_resumes`.
