# Career-ops PDF Mode — Distilled

Source: https://github.com/santifer/career-ops/blob/main/modes/pdf.md (MIT).

## Pipeline (15 steps, summarized)

1. Read `cv.md` (or `user_resumes.raw_text` in Rova).
2. Read job description (from `jobs.jd`).
3. Detect target language + location (locale).
4. Extract 15-20 keywords from the JD (LiteLLM call, `rova-classify` role).
5. Rewrite professional summary to inject high-priority keywords organically.
6. Rewrite first bullet of each work-experience role to surface matching skills.
7. Rebuild a "Core Competencies" block with the keywords.
8. Build skills section from CV's known list, ordered by JD relevance.
9. Build projects section, prioritizing JD-aligned projects.
10. Build certifications.
11. Build education.
12. Render the HTML template (`cv-template.html`) with all variables filled.
13. Run Playwright `page.pdf()` to convert HTML → PDF.
14. Compute keyword coverage report (% of JD keywords present in CV).
15. Persist PDF to Supabase Storage `resumes` bucket; upsert URL into `application_tracker.tailored_pdf_url`.

## ATS compliance rules

- Single-column layout (no sidebars)
- Standard section headers ("Professional Summary", "Work Experience", "Education", etc.)
- Selectable text only (never rasterized images of text)
- UTF-8 encoding, no nested tables
- Bullets are real `<ul><li>`, not text-art
- Hyphens not en/em dashes in bullets

## Design specs (verbatim)

- Typography: Space Grotesk (headings, 600-700) + DM Sans (body, 400-500)
- Self-host fonts in `fonts/` (woff2 ranges)
- Header: 2px gradient line cyan→purple (hsl(187,74%,32%) → hsl(270,70%,45%))
- Body: 11px / 1.5 line-height, color #1a1a2e on #ffffff
- Margins: 0.6 inch (career-ops convention)
- Section titles: uppercase, letter-spacing 0.06em, cyan color, 1.5px border-bottom

## Ethical keyword injection rule

Reformulate existing experience using exact JD vocabulary — but never invent qualifications.
Example transformation:
- Before: "LLM workflows with retrieval"
- After: "RAG pipeline design" *(only if user genuinely did design RAG pipelines)*

If the user's CV doesn't support a JD keyword, omit it. Don't pretend.

## Implementation notes for Rova

- Tool: `rova-agent/src/rova_agent/tools/registry/pdf_render.py`
- Use existing Playwright worker in rova-agent (no new browser process).
- Template path: `agent-workspace/career-ops-imports/cv-template.html` (port to `rova-agent/src/rova_agent/assets/cv-template.html` for runtime).
- LLM call for keyword extraction: `llm_chat(role='rova-classify', messages=[...])` → JSON list of keywords.
- LLM call for summary/bullet rewrite: `llm_chat(role='rova-exec', messages=[...])` with explicit "do not invent" guardrail in system prompt.
- Output: bytes of PDF + `keyword_coverage` float (0-1) + `keywords_used` array.
- Persistence: caller (route handler) uploads to Supabase Storage and updates `application_tracker.tailored_pdf_url`.
