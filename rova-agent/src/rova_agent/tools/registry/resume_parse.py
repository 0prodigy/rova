"""
rova_agent.tools.registry.resume_parse — T-CODER-01 resume_parse tool.

Extracts structured fields (name, email, skills, work, education) from a
PDF/DOCX/TXT resume file. Local extraction first (pypdf / python-docx /
plain-text read), then a single LiteLLM ``rova-classify`` call to coerce the
raw text into the JSON schema documented in T-CODER-01.

Returns a dict; never raises on user-input errors. On unrecoverable
extraction failures (encrypted PDF, missing file, unreadable content) the
return is shaped::

    {"ok": False, "error": "<reason>", "schema_version": "v1"}

On LLM-output corruption (non-JSON or partial JSON) the tool falls back to
returning ``raw_text`` only, plus the ``schema_version``. The agent can then
decide whether to retry, ask the user, or proceed with raw text.
"""

from __future__ import annotations

import json
import re
import uuid
from pathlib import Path
from typing import Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

logger = structlog.get_logger(__name__)


# ── Args schema ──────────────────────────────────────────────────────────────


class ResumeParseArgs(BaseModel):
    """Validated arguments for resume_parse."""

    file_path: str = Field(
        ...,
        description="Absolute path to a .pdf, .docx, or .txt resume in the goal sandbox.",
    )
    schema_version: str = Field(
        default="v1",
        description="Output schema version. Bump if the consumer schema changes.",
    )


# ── Extraction helpers ───────────────────────────────────────────────────────


def _extract_pdf(path: Path) -> tuple[str | None, str | None]:
    """Return (raw_text, error). On encrypted/corrupt PDFs returns (None, error_str)."""
    from pypdf import PdfReader
    from pypdf.errors import PdfReadError

    try:
        reader = PdfReader(str(path))
    except PdfReadError as exc:
        return None, f"pdf_read_error: {exc}"
    except Exception as exc:  # pragma: no cover — corrupt header
        return None, f"pdf_open_error: {exc}"

    if reader.is_encrypted:
        # Try empty password (some PDFs are "encrypted" with no real password)
        try:
            if not reader.decrypt(""):
                return None, "encrypted"
        except Exception:
            return None, "encrypted"

    parts: list[str] = []
    for page in reader.pages:
        try:
            parts.append(page.extract_text() or "")
        except Exception as exc:  # pragma: no cover — page-level extractor bugs
            logger.warning("resume_parse.pdf_page_failed", error=str(exc))
            continue
    return "\n".join(parts).strip(), None


def _extract_docx(path: Path) -> tuple[str | None, str | None]:
    """Return (raw_text, error)."""
    try:
        from docx import Document
    except ImportError as exc:  # pragma: no cover — guarded by deps
        return None, f"docx_import_error: {exc}"

    try:
        doc = Document(str(path))
    except Exception as exc:
        return None, f"docx_open_error: {exc}"

    parts = [p.text for p in doc.paragraphs if p.text]
    # Also grab table cells (resumes often use tables for layout)
    for table in doc.tables:
        for row in table.rows:
            for cell in row.cells:
                if cell.text:
                    parts.append(cell.text)
    return "\n".join(parts).strip(), None


def _extract_txt(path: Path) -> tuple[str | None, str | None]:
    try:
        return path.read_text(encoding="utf-8", errors="replace").strip(), None
    except Exception as exc:
        return None, f"txt_read_error: {exc}"


def _extract_raw(path: Path) -> tuple[str | None, str | None]:
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        return _extract_pdf(path)
    if suffix == ".docx":
        return _extract_docx(path)
    if suffix in (".txt", ".md"):
        return _extract_txt(path)
    return None, f"unsupported_extension: {suffix or '<none>'}"


# ── LLM coercion ─────────────────────────────────────────────────────────────


_LLM_SYSTEM = (
    "You are a resume parser. Given the raw text of a resume, return a SINGLE "
    "JSON object (no prose, no markdown fences) with the following keys: "
    'name, email, phone, links (array of strings), summary, skills (array), '
    'work (array of {company, title, start, end, bullets[]}), '
    'education (array of {school, degree, year}). '
    "Use null for unknown scalars and [] for unknown arrays. "
    "Dates should be 'YYYY-MM' strings or 'present'."
)


_JSON_OBJECT_RE = re.compile(r"\{.*\}", re.DOTALL)


def _try_parse_json(text: str) -> dict | None:
    """Best-effort: parse text as JSON, falling back to a regex-extracted object."""
    text = text.strip()
    if not text:
        return None
    # Strip code fences if present
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        out = json.loads(text)
        return out if isinstance(out, dict) else None
    except json.JSONDecodeError:
        pass
    # Regex extract the largest {...} block
    m = _JSON_OBJECT_RE.search(text)
    if m:
        try:
            out = json.loads(m.group(0))
            return out if isinstance(out, dict) else None
        except json.JSONDecodeError:
            return None
    return None


async def _coerce_with_llm(
    *, raw_text: str, run_id: str, user_id: str
) -> dict | None:
    """Single LiteLLM call (rova-classify) to structure the resume. Returns dict or None."""
    # Local import keeps the module importable even when the LLM client deps
    # aren't fully wired in tests that don't exercise this path.
    from rova_agent import llm as _llm

    try:
        content = await _llm.llm_chat(
            run_id=run_id,
            user_id=user_id,
            role="rova-classify",
            messages=[
                {"role": "system", "content": _LLM_SYSTEM},
                {"role": "user", "content": raw_text[:20000]},
            ],
            max_tokens=1500,
            temperature=0.0,
        )
    except Exception as exc:
        logger.warning("resume_parse.llm_failed", error=str(exc))
        return None

    return _try_parse_json(content)


# ── Tool ─────────────────────────────────────────────────────────────────────


class Tool(BaseTool):
    """Extract structured fields from a PDF/DOCX/TXT resume file."""

    name: str = "resume_parse"
    description: str = "Extract structured fields from a PDF/DOCX resume file."
    args_schema: Type[BaseModel] = ResumeParseArgs

    # Registry metadata
    category: str = "files"
    sandbox_required: bool = False

    def _run(self, *args, **kwargs):
        raise NotImplementedError("async-only")

    async def _arun(
        self,
        file_path: str,
        schema_version: str = "v1",
        **kwargs,
    ) -> dict:
        run_id = kwargs.get("run_id") or str(uuid.uuid4())
        user_id = kwargs.get("user_id") or str(uuid.uuid4())

        path = Path(file_path)
        if not path.exists() or not path.is_file():
            return {
                "ok": False,
                "error": "file_not_found",
                "schema_version": schema_version,
            }

        # Empty file short-circuit
        try:
            if path.stat().st_size == 0:
                return {
                    "ok": False,
                    "error": "empty_file",
                    "schema_version": schema_version,
                }
        except OSError as exc:
            return {
                "ok": False,
                "error": f"stat_error: {exc}",
                "schema_version": schema_version,
            }

        raw_text, err = _extract_raw(path)
        if err is not None:
            return {
                "ok": False,
                "error": err,
                "schema_version": schema_version,
            }

        if not raw_text:
            return {
                "ok": False,
                "error": "no_text_extracted",
                "schema_version": schema_version,
                "raw_text": "",
            }

        coerced = await _coerce_with_llm(
            raw_text=raw_text, run_id=run_id, user_id=user_id
        )

        if coerced is None:
            # LLM unavailable or returned junk — still succeed with raw_text only
            logger.info("resume_parse.fallback_raw_only", path=str(path))
            return {
                "schema_version": schema_version,
                "ok": True,
                "raw_text": raw_text,
            }

        # Merge LLM output with our schema invariants
        result: dict = {
            "schema_version": schema_version,
            "ok": True,
            "name": coerced.get("name"),
            "email": coerced.get("email"),
            "phone": coerced.get("phone"),
            "links": coerced.get("links") or [],
            "summary": coerced.get("summary"),
            "skills": coerced.get("skills") or [],
            "work": coerced.get("work") or [],
            "education": coerced.get("education") or [],
            "raw_text": raw_text,
        }
        logger.info(
            "resume_parse.done",
            path=str(path),
            chars=len(raw_text),
            skills=len(result["skills"]),
            work_items=len(result["work"]),
        )
        return result
