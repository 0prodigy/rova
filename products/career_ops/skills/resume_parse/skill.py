"""
products/career_ops — resume-parse skill.

Phase 1 Slice 1c: extract PDF text via pypdf, ask the LLM (rova-exec)
for a structured ResumeProfile, persist to ext_career_ops.resumes.

The PDF lives at system.blobs key `career-ops/<resume_id>.pdf`. The
caller (UI route or CLI) uploads first via `system.blobs.put`, then
hands the key to this skill.

Adapted from github.com/santifer/career-ops (MIT) — only the
ResumeProfile shape is similar; prompt + DB layer are Rova-native.
"""

from __future__ import annotations

import io
import json
import os
from typing import Any

import structlog
from pydantic import BaseModel, Field, ValidationError
from pypdf import PdfReader

from products.career_ops.product import PRODUCT
from system.db import acquire, fetchrow
from system.llm import llm_chat

logger = structlog.get_logger(__name__)


# ── ResumeProfile shape ──────────────────────────────────────────────────


class WorkExperience(BaseModel):
    # All fields optional + defaults — real resumes vary widely in shape;
    # the LLM mirrors that variability. We'd rather have a row with most
    # fields filled than reject the whole resume on a missing title.
    model_config = {"extra": "ignore"}

    company: str = ""
    title: str = ""
    start_date: str | None = None
    end_date: str | None = None
    location: str | None = None
    bullets: list[str] = Field(default_factory=list)


class Education(BaseModel):
    model_config = {"extra": "ignore"}

    institution: str = ""
    degree: str | None = None
    field_of_study: str | None = None
    start_date: str | None = None
    end_date: str | None = None


class ResumeProfile(BaseModel):
    model_config = {"extra": "ignore"}

    name: str = ""
    email: str | None = None
    phone: str | None = None
    location: str | None = None
    summary: str = ""
    skills: list[str] = Field(default_factory=list)
    work_experience: list[WorkExperience] = Field(default_factory=list)
    education: list[Education] = Field(default_factory=list)


_SYSTEM_PROMPT = (
    "You are a resume parser. Extract the candidate's profile from the "
    "supplied resume text into structured JSON. Skills are individual "
    "technologies / tools / methodologies, not categories. Bullets are "
    "verbatim from the resume — do not rewrite. If a field is missing, "
    "omit it. Output JSON only."
)


def _user_prompt(text: str) -> str:
    clipped = text[:12000]
    return (
        "Return JSON of shape: {\"name\": str, \"email\": str?, "
        "\"phone\": str?, \"location\": str?, \"summary\": str, "
        "\"skills\": [str], \"work_experience\": [{...}], "
        "\"education\": [{...}]}. JSON only.\n\n"
        f"=== RESUME TEXT ===\n{clipped}"
    )


def _read_pdf_bytes_from_blobs(path: str) -> bytes:
    """
    Download bytes from Supabase Storage. We avoid importing supabase
    here to keep the skill light; system.blobs.signed_url + httpx is
    enough.
    """
    from system.blobs import signed_url

    import httpx

    url = signed_url(PRODUCT, path)
    with httpx.Client(timeout=30.0) as client:
        resp = client.get(url)
        resp.raise_for_status()
        return resp.content


def _read_pdf_bytes_from_local(local_path: str) -> bytes:
    with open(local_path, "rb") as fh:
        return fh.read()


def extract_text(pdf_bytes: bytes) -> str:
    reader = PdfReader(io.BytesIO(pdf_bytes))
    chunks: list[str] = []
    for page in reader.pages:
        try:
            chunks.append(page.extract_text() or "")
        except Exception as exc:  # noqa: BLE001
            logger.warning("resume_parse.page_extract_failed", error=str(exc))
    return "\n".join(chunks)


async def run(inputs: dict[str, Any]) -> dict[str, Any]:
    """
    Args:
      inputs.pdf_blob_path:   system.blobs key OR absolute local path
                              (if the path starts with '/' we treat it as
                              local — useful for CLI / smoke tests where
                              the PDF hasn't been uploaded yet).
      inputs.resume_id:       optional existing row to update
      inputs.run_id:          public.agent_runs.id (required)
      inputs.user_id:         public.profiles.id (required)
      inputs.model_role:      default 'rova-exec'

    Returns:
      {"resume_id": str, "parsed": dict}
    """
    pdf_path = inputs["pdf_blob_path"]
    resume_id = inputs.get("resume_id")
    run_id = inputs["run_id"]
    user_id = inputs["user_id"]
    model_role = inputs.get("model_role", "rova-exec")

    # Treat as local file if the path resolves to a real file on disk
    # (absolute OR relative to cwd). Otherwise treat as a blobs key and
    # fetch via signed URL.
    is_local = os.path.exists(pdf_path)
    if is_local:
        pdf_bytes = _read_pdf_bytes_from_local(pdf_path)
        stored_path = os.path.abspath(pdf_path)
    else:
        pdf_bytes = _read_pdf_bytes_from_blobs(pdf_path)
        stored_path = pdf_path

    text = extract_text(pdf_bytes)
    if not text.strip():
        raise RuntimeError("resume-parse: no text extracted from PDF")

    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": _user_prompt(text)},
    ]
    raw = await llm_chat(
        PRODUCT,
        run_id=run_id,
        user_id=user_id,
        role=model_role,
        messages=messages,
        max_tokens=2048,
        temperature=0.1,
        response_format={"type": "json_object"},
    )
    try:
        data = json.loads(raw)
        profile = ResumeProfile.model_validate(data)
    except (json.JSONDecodeError, ValidationError) as exc:
        raise RuntimeError(
            f"resume-parse: failed to parse LLM output: {exc}; raw_head={raw[:200]!r}"
        ) from exc

    profile_json = profile.model_dump()

    # Upsert
    if resume_id:
        async with acquire(PRODUCT) as conn:
            await conn.execute(
                f"""
                UPDATE {PRODUCT.ext_schema}.resumes
                   SET parsed_json = $2::jsonb, pdf_blob_path = $3
                 WHERE id = $1::uuid
                """,
                resume_id,
                json.dumps(profile_json),
                stored_path,
            )
    else:
        row = await fetchrow(
            PRODUCT,
            """
            INSERT INTO {schema}.resumes (user_id, pdf_blob_path, parsed_json)
            VALUES ($1::uuid, $2, $3::jsonb)
            RETURNING id
            """,
            user_id,
            stored_path,
            json.dumps(profile_json),
        )
        resume_id = str(row["id"])

    logger.info(
        "resume_parse.done",
        resume_id=resume_id,
        skills_count=len(profile.skills),
        experience_count=len(profile.work_experience),
    )
    return {"resume_id": resume_id, "parsed": profile_json}
