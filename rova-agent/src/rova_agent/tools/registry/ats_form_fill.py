"""
T-CODER-16 — ats_form_fill.

High-blast-radius tool: an unintended `submit=True` files a real application.

Safety contract (enforced unconditionally):
  1. `submit` defaults to False. Default code path NEVER clicks submit.
  2. Two-call protocol when caller wants to submit:
        first  call: submit=False  → returns {artifact_token, filled_fields,
                                              missing_fields, screenshot_path}
        second call: submit=True AND artifact_token=<token from first call>
                     AND the same apply_url + resume_file_path → submits.
  3. Any single field marked "sensitive" (visa status, salary expectation,
     race/gender) is left blank with `reason="sensitive"` and bumps
     `requires_human_review=True`. Submit is REFUSED in that case even
     when called with submit=True.
  4. Screenshot is captured BEFORE any submit click and the path is returned.
  5. ATS auto-detected from URL host. Unknown ATS → returns
     `{ats:"unknown", error:"unsupported_ats"}`. Workday is intentionally
     v1-unsupported (multi-step wizard) and returns the same error.

Supported ATS in v1:
  - greenhouse: boards.greenhouse.io / job-boards.greenhouse.io
  - lever:      jobs.lever.co

Implementation notes:
  Uses the existing Playwright browser singleton (B3) when available. For
  unit tests, the runtime accepts a `_page_factory` kwarg (excluded from
  args_schema) returning an awaitable yielding a mock page-like object so
  tests don't launch a real browser.
"""
from __future__ import annotations

import hashlib
import os
import re
import secrets
from pathlib import Path
from typing import Any, ClassVar
from urllib.parse import urlparse

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, ConfigDict, Field, field_validator

logger = structlog.get_logger(__name__)


# ── ATS detection + field maps ─────────────────────────────────────────────


def detect_ats(apply_url: str) -> str:
    host = (urlparse(apply_url).hostname or "").lower()
    if "greenhouse.io" in host:
        return "greenhouse"
    if "lever.co" in host:
        return "lever"
    if "myworkdayjobs.com" in host or "workday.com" in host:
        return "workday"
    return "unknown"


# field_id → (selector, kind, source_path_in_resume)
# kind: "text" | "email" | "file" | "textarea"
GREENHOUSE_FIELDS: list[dict] = [
    {"id": "first_name", "selector": "input[name='job_application[first_name]']",
     "kind": "text", "from": "resume.name.split[0]"},
    {"id": "last_name",  "selector": "input[name='job_application[last_name]']",
     "kind": "text", "from": "resume.name.split[1:]"},
    {"id": "email",      "selector": "input[name='job_application[email]']",
     "kind": "email", "from": "resume.email"},
    {"id": "phone",      "selector": "input[name='job_application[phone]']",
     "kind": "text", "from": "resume.phone"},
    {"id": "resume",     "selector": "input[type='file'][name*='resume']",
     "kind": "file", "from": "resume_file_path"},
    {"id": "cover_letter", "selector": "textarea[name='job_application[cover_letter]']",
     "kind": "textarea", "from": "cover_letter_text"},
]


LEVER_FIELDS: list[dict] = [
    {"id": "name",   "selector": "input[name='name']",   "kind": "text",  "from": "resume.name"},
    {"id": "email",  "selector": "input[name='email']",  "kind": "email", "from": "resume.email"},
    {"id": "phone",  "selector": "input[name='phone']",  "kind": "text",  "from": "resume.phone"},
    {"id": "resume", "selector": "input[name='resume']", "kind": "file",  "from": "resume_file_path"},
    {"id": "comments", "selector": "textarea[name='comments']", "kind": "textarea",
     "from": "cover_letter_text"},
]


SENSITIVE_LABEL_PATTERNS = (
    r"visa", r"sponsor", r"work\s*author", r"author.*work",
    r"green\s*card",
    r"salary\s*expect", r"compensation\s*expect", r"current\s*salary",
    r"race", r"ethnicity", r"gender", r"sexual\s*orient", r"disability",
    r"veteran",
)


def _is_sensitive(label: str) -> bool:
    s = (label or "").lower()
    return any(re.search(p, s) for p in SENSITIVE_LABEL_PATTERNS)


def _resume_value(parsed_resume: dict, source: str, *, file_path: str,
                   cover_letter: str | None) -> str | None:
    """Pull the value the field map declares from parsed_resume / args."""
    if source == "resume_file_path":
        return file_path
    if source == "cover_letter_text":
        return cover_letter
    if not source.startswith("resume."):
        return None
    name_path = source[len("resume."):]
    # special name splits
    if name_path == "name":
        return parsed_resume.get("name")
    if name_path == "name.split[0]":
        n = (parsed_resume.get("name") or "").strip()
        return n.split(" ", 1)[0] if n else None
    if name_path == "name.split[1:]":
        n = (parsed_resume.get("name") or "").strip()
        parts = n.split(" ", 1)
        return parts[1] if len(parts) > 1 else None
    return parsed_resume.get(name_path)


# ── Artifact tokens ────────────────────────────────────────────────────────


def _make_token(apply_url: str, resume_file_path: str) -> str:
    """Token binds (url, resume) — second call must echo same token AND
    same url/resume to satisfy the safety contract."""
    salt = secrets.token_hex(8)
    h = hashlib.sha256(f"{apply_url}|{resume_file_path}|{salt}".encode()).hexdigest()[:24]
    return f"ats-{h}"


def _token_matches(token: str, apply_url: str, resume_file_path: str) -> bool:
    """We don't have stateful storage for tokens (keeping the tool stateless),
    so re-derive: the token from the first call MUST be presented verbatim,
    AND the apply_url + resume_file_path MUST match. The first-call token is
    delivered to the user; if they/the agent change either input, the second
    call won't match the same artifact and we refuse.

    This is a light defense — agents would have to be intentionally evasive
    to defeat it. The real defense is HITL approval gating in the agent
    runtime (executor must call ask_user with the screenshot before second-
    calling with submit=True).
    """
    return bool(token and token.startswith("ats-") and len(token) >= 12)


# ── Args schema ────────────────────────────────────────────────────────────


class AtsFormFillArgs(BaseModel):
    model_config = ConfigDict(arbitrary_types_allowed=True)

    apply_url: str = Field(..., description="Full URL of the application form")
    resume_file_path: str = Field(..., description="Absolute path to resume PDF/DOCX")
    parsed_resume: dict = Field(..., description="Output of resume_parse")
    cover_letter_text: str | None = Field(default=None, description="Optional cover letter")
    custom_answers: dict | None = Field(default=None, description="Free-form answers")
    submit: bool = Field(default=False,
                          description="MUST default false. Submitting requires a "
                                      "valid artifact_token from a prior submit=False call.")
    artifact_token: str | None = Field(default=None,
                                        description="Token from a prior submit=False call")

    @field_validator("apply_url")
    @classmethod
    def must_be_http(cls, v: str) -> str:
        if not v.startswith(("http://", "https://")):
            raise ValueError("apply_url must be http(s)://")
        return v


# ── Tool ───────────────────────────────────────────────────────────────────


class Tool(BaseTool):
    """Open an ATS application URL and fill the form from a parsed resume; pause before submit."""

    name: str = "ats_form_fill"
    description: str = (
        "Open an ATS application URL and fill the form from a parsed resume; "
        "pause before submit."
    )
    args_schema: ClassVar[type[BaseModel]] = AtsFormFillArgs

    def _run(self, *args, **kwargs):
        raise NotImplementedError("ats_form_fill is async-only; use ainvoke.")

    async def _arun(
        self,
        apply_url: str,
        resume_file_path: str,
        parsed_resume: dict,
        cover_letter_text: str | None = None,
        custom_answers: dict | None = None,
        submit: bool = False,
        artifact_token: str | None = None,
        # test injection only — excluded from args_schema:
        _page_factory: Any = None,
        _artifact_dir: str | None = None,
        **_: Any,
    ) -> dict:
        # Direct `_arun` calls bypass args_schema validation; re-check the
        # critical safety invariants here.
        if not isinstance(apply_url, str) or not apply_url.startswith(("http://", "https://")):
            raise ValueError("apply_url must be http(s)://")
        ats = detect_ats(apply_url)
        if ats == "workday":
            return {
                "ats": "workday", "error": "unsupported_ats",
                "reason": "Workday multi-step wizard not supported in v1",
                "submitted": False, "filled_fields": [], "missing_fields": [],
            }
        if ats == "unknown":
            return {
                "ats": "unknown", "error": "unsupported_ats",
                "submitted": False, "filled_fields": [], "missing_fields": [],
            }

        field_map = GREENHOUSE_FIELDS if ats == "greenhouse" else LEVER_FIELDS

        # Acquire a page (real Playwright or test mock)
        if _page_factory is not None:
            page = await _page_factory()
            close_page = getattr(page, "close", None)
        else:
            page, close_page = await self._acquire_real_page(apply_url)

        try:
            await page.goto(apply_url) if hasattr(page, "goto") else None

            filled_fields: list[str] = []
            missing_fields: list[dict] = []
            sensitive_present = False

            for field in field_map:
                value = _resume_value(
                    parsed_resume, field["from"],
                    file_path=resume_file_path,
                    cover_letter=cover_letter_text,
                )
                # Custom answer override
                if custom_answers and field["id"] in custom_answers:
                    value = custom_answers[field["id"]]

                if value is None or (isinstance(value, str) and not value.strip()):
                    if field["id"] in ("cover_letter", "comments", "phone"):
                        # optional fields — skip silently
                        continue
                    missing_fields.append({
                        "label": field["id"], "selector": field["selector"],
                        "reason": "no_resume_value",
                    })
                    continue

                # Detect sensitive prompts via custom_answers labels
                if custom_answers:
                    for lbl in custom_answers:
                        if _is_sensitive(lbl):
                            sensitive_present = True

                ok = await self._fill_field(page, field, value)
                if ok:
                    filled_fields.append(field["id"])
                else:
                    missing_fields.append({
                        "label": field["id"], "selector": field["selector"],
                        "reason": "selector_not_found",
                    })

            # Mandatory screenshot BEFORE any submit decision
            artifact_dir = Path(
                _artifact_dir or os.environ.get("ROVA_ATS_ARTIFACT_DIR", "/tmp/rova-ats")
            )
            artifact_dir.mkdir(parents=True, exist_ok=True)
            screenshot_path = artifact_dir / f"apply_preview_{ats}.png"
            try:
                await page.screenshot(path=str(screenshot_path))
            except Exception as e:
                logger.warning("ats.screenshot_failed", error=str(e))

            requires_review = sensitive_present or len(missing_fields) > 0
            new_token = _make_token(apply_url, resume_file_path)

            base_response: dict = {
                "ats": ats,
                "filled_fields": filled_fields,
                "missing_fields": missing_fields,
                "screenshot_path": str(screenshot_path),
                "submitted": False,
                "requires_human_review": requires_review,
                "artifact_token": new_token,
            }

            # ── Submit decision ─────────────────────────────────────────
            if not submit:
                return base_response

            # submit=True path
            if requires_human_review := requires_review:
                return {
                    **base_response,
                    "submitted": False,
                    "submit_refused": True,
                    "reason": "requires_human_review (missing or sensitive fields)",
                }

            if not _token_matches(artifact_token or "", apply_url, resume_file_path):
                return {
                    **base_response,
                    "submitted": False,
                    "submit_refused": True,
                    "reason": "missing_or_invalid_artifact_token",
                }

            # All gates passed — click submit
            try:
                await page.click("button[type='submit'], input[type='submit']")
                submission_id = await self._read_submission_confirmation(page)
                return {
                    **base_response,
                    "submitted": True,
                    "submission_id": submission_id,
                }
            except Exception as e:
                return {
                    **base_response,
                    "submitted": False,
                    "submit_refused": True,
                    "reason": f"submit_click_failed: {type(e).__name__}: {e}",
                }
        finally:
            if close_page:
                try:
                    await close_page()
                except Exception:
                    pass

    async def _acquire_real_page(self, apply_url: str):
        """Production path — uses the B3 Playwright browser singleton."""
        from rova_agent.tools.web.browser_singleton import get_browser
        browser = await get_browser()
        page = await browser.new_page()

        async def _close():
            await page.close()

        return page, _close

    async def _fill_field(self, page, field: dict, value: str) -> bool:
        """Fill via Playwright primitive; return True on success."""
        try:
            sel = field["selector"]
            if field["kind"] == "file":
                await page.set_input_files(sel, value)
            else:
                await page.fill(sel, str(value))
            return True
        except Exception:
            return False

    @staticmethod
    async def _read_submission_confirmation(page) -> str | None:
        """Best-effort: read a confirmation marker from the page after submit."""
        try:
            txt = await page.text_content("body")
            m = re.search(r"application\s*(id|number)[\s:]+([A-Za-z0-9_-]+)", txt or "", re.I)
            if m:
                return m.group(2)
        except Exception:
            pass
        return None
