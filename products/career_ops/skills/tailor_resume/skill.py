"""
products/career_ops — tailor-resume skill.

Phase 1 Slice 1c: rewrite the resume's summary + bullets to emphasise
overlap with a specific JD; render to PDF via templates/resume.html
(Playwright HTML→PDF). Persists to ext_career_ops.tailored_resumes.

Render path is optional — if Playwright isn't available or a smoke run
sets render_pdf=False, we persist the markdown only and skip the PDF
upload.

Adapted from github.com/santifer/career-ops (MIT) — only the HTML
template structure (templates/resume.html) is borrowed.
"""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

import structlog

from products.career_ops.product import PRODUCT
from system.blobs import put as blobs_put
from system.db import acquire, fetchrow, query
from system.llm import llm_chat

logger = structlog.get_logger(__name__)

_SYSTEM_PROMPT = (
    "You are a senior resume writer. Rewrite the candidate's resume to "
    "emphasise overlap with a specific job description WITHOUT inventing "
    "experience. Keep all factual content (companies, dates, titles, "
    "education) verbatim. You may rewrite the summary and rephrase up to "
    "60% of the bullets. Output markdown only with these sections in "
    "order: # <Name>, ## Summary, ## Skills, ## Experience, ## Education. "
    "Use - bullets for skills (comma-separated is fine) and dash bullets "
    "under each experience role. Markdown only — no preamble."
)


def _user_prompt(resume_profile: dict[str, Any], job: dict[str, Any]) -> str:
    profile_json = json.dumps(resume_profile, ensure_ascii=False)[:6000]
    desc = (job.get("description_md") or "")[:6000]
    return (
        "=== CANDIDATE PROFILE (JSON) ===\n"
        f"{profile_json}\n\n"
        "=== TARGET JOB ===\n"
        f"Title: {job.get('title')}\n"
        f"Company: {job.get('company')}\n\n"
        "=== JOB DESCRIPTION ===\n"
        f"{desc}\n\n"
        "Return tailored resume as markdown ONLY."
    )


def _markdown_to_html(name: str, markdown_body: str) -> str:
    """Light-weight md->html sufficient for the resume template.

    For Slice 1c we keep this simple — the template wraps the body in a
    div; the body itself is escaped markdown rendered via mistune if
    available, else a hand-rolled tiny renderer that handles ##, ###, -
    bullets, and **bold**. This is good enough for the seed run; Slice
    1d can swap for a richer renderer if the user wants it.
    """
    try:
        import mistune  # type: ignore

        html_body = mistune.html(markdown_body)  # type: ignore[no-untyped-call]
    except ImportError:
        html_body = _tiny_md_to_html(markdown_body)

    template_path = Path(__file__).resolve().parents[2] / "templates" / "resume.html"
    template = template_path.read_text()
    return template.replace("{{NAME}}", name).replace("{{BODY}}", html_body)


def _tiny_md_to_html(md: str) -> str:
    """Tiny inline md->html — handles #, ##, ###, -, **bold**, blank lines."""
    out: list[str] = []
    in_list = False
    for raw_line in md.splitlines():
        line = raw_line.rstrip()
        if not line:
            if in_list:
                out.append("</ul>")
                in_list = False
            out.append("")
            continue
        # Handle headers
        if line.startswith("### "):
            if in_list:
                out.append("</ul>")
                in_list = False
            out.append(f"<h3>{_inline(line[4:])}</h3>")
            continue
        if line.startswith("## "):
            if in_list:
                out.append("</ul>")
                in_list = False
            out.append(f"<h2>{_inline(line[3:])}</h2>")
            continue
        if line.startswith("# "):
            if in_list:
                out.append("</ul>")
                in_list = False
            out.append(f"<h1>{_inline(line[2:])}</h1>")
            continue
        if line.lstrip().startswith("- "):
            if not in_list:
                out.append("<ul>")
                in_list = True
            text = line.lstrip()[2:]
            out.append(f"<li>{_inline(text)}</li>")
            continue
        if in_list:
            out.append("</ul>")
            in_list = False
        out.append(f"<p>{_inline(line)}</p>")
    if in_list:
        out.append("</ul>")
    return "\n".join(out)


def _inline(text: str) -> str:
    # **bold**
    chunks: list[str] = []
    i = 0
    while i < len(text):
        if text.startswith("**", i):
            end = text.find("**", i + 2)
            if end != -1:
                chunks.append(f"<strong>{text[i+2:end]}</strong>")
                i = end + 2
                continue
        chunks.append(text[i])
        i += 1
    return "".join(chunks)


async def _render_pdf(html: str) -> bytes | None:
    """Playwright HTML→PDF. Returns None if Playwright is unavailable
    or rendering fails (logged, non-fatal)."""
    try:
        from playwright.async_api import async_playwright
    except ImportError:
        logger.warning("tailor_resume.playwright_unavailable")
        return None

    try:
        async with async_playwright() as pw:
            browser = await pw.chromium.launch(headless=True)
            try:
                page = await browser.new_page()
                await page.set_content(html, wait_until="networkidle")
                pdf_bytes = await page.pdf(
                    format="Letter",
                    print_background=True,
                    margin={"top": "0.5in", "right": "0.5in", "bottom": "0.5in", "left": "0.5in"},
                )
                return pdf_bytes
            finally:
                await browser.close()
    except Exception as exc:  # noqa: BLE001
        logger.warning("tailor_resume.pdf_render_failed", error=str(exc))
        return None


async def run(inputs: dict[str, Any]) -> dict[str, Any]:
    """
    Args:
      inputs.run_id:           public.agent_runs.id
      inputs.user_id:          public.profiles.id
      inputs.match_id:         ext_career_ops.matches.id
      inputs.resume_profile:   parsed_json
      inputs.render_pdf?:      bool, default True
      inputs.model_role:       default 'rova-plan'

    Returns:
      {"tailored_resume_id": str, "pdf_blob_path": str | None}
    """
    run_id = inputs["run_id"]
    user_id = inputs["user_id"]
    match_id = inputs["match_id"]
    resume_profile = inputs["resume_profile"]
    render_pdf = bool(inputs.get("render_pdf", True))
    model_role = inputs.get("model_role", "rova-plan")

    # Pull the job linked to this match.
    job_row = await fetchrow(
        PRODUCT,
        """
        SELECT j.id, j.title, j.company, j.location, j.url, j.description_md
          FROM {schema}.matches m
          JOIN {schema}.jobs j ON j.id = m.job_id
         WHERE m.id = $1::uuid
        """,
        match_id,
    )
    if not job_row:
        raise RuntimeError(f"tailor-resume: match {match_id} not found")
    job = dict(job_row)

    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": _user_prompt(resume_profile, job)},
    ]
    md = await llm_chat(
        PRODUCT,
        run_id=run_id,
        user_id=user_id,
        role=model_role,
        messages=messages,
        max_tokens=2048,
        temperature=0.4,
    )

    # Insert tailored row first so we have its id for the PDF path.
    insert_row = await fetchrow(
        PRODUCT,
        """
        INSERT INTO {schema}.tailored_resumes (match_id, resume_md)
        VALUES ($1::uuid, $2)
        RETURNING id
        """,
        match_id,
        md,
    )
    tailored_id = str(insert_row["id"])

    pdf_blob_path: str | None = None
    if render_pdf:
        name = resume_profile.get("name", "Candidate")
        html = _markdown_to_html(name, md)
        pdf_bytes = await _render_pdf(html)
        if pdf_bytes is not None:
            try:
                stored_key = blobs_put(
                    PRODUCT,
                    f"tailored/{tailored_id}.pdf",
                    pdf_bytes,
                    content_type="application/pdf",
                )
                pdf_blob_path = stored_key
                async with acquire(PRODUCT) as conn:
                    await conn.execute(
                        f"""
                        UPDATE {PRODUCT.ext_schema}.tailored_resumes
                           SET pdf_blob_path = $2
                         WHERE id = $1::uuid
                        """,
                        tailored_id,
                        stored_key,
                    )
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "tailor_resume.pdf_upload_failed",
                    tailored_id=tailored_id,
                    error=str(exc),
                )

    logger.info(
        "tailor_resume.done",
        tailored_id=tailored_id,
        pdf_blob_path=pdf_blob_path,
    )
    return {"tailored_resume_id": tailored_id, "pdf_blob_path": pdf_blob_path}
