"""T-CODER-16 ats_form_fill — safety + correctness tests with mock pages."""
from __future__ import annotations

from pathlib import Path

import pytest

from rova_agent.tools.registry.ats_form_fill import (
    Tool as AtsFormFillTool,
    detect_ats,
    _is_sensitive,
)


class FakePage:
    """Minimal async page with .goto/.fill/.set_input_files/.click/.screenshot/.text_content."""

    def __init__(self, *, fail_selectors: set[str] | None = None,
                 confirmation_text: str | None = None,
                 fail_submit: bool = False):
        self.filled: dict[str, str] = {}
        self.uploaded: dict[str, str] = {}
        self.clicks: list[str] = []
        self.fail_selectors = fail_selectors or set()
        self.confirmation_text = confirmation_text
        self.fail_submit = fail_submit
        self.closed = False

    async def goto(self, url: str): self.url = url

    async def fill(self, sel: str, val: str):
        if sel in self.fail_selectors:
            raise RuntimeError("selector_not_found")
        self.filled[sel] = val

    async def set_input_files(self, sel: str, path: str):
        if sel in self.fail_selectors:
            raise RuntimeError("selector_not_found")
        self.uploaded[sel] = path

    async def click(self, sel: str):
        if self.fail_submit:
            raise RuntimeError("network_error")
        self.clicks.append(sel)

    async def screenshot(self, path: str): self.screenshot_path = path

    async def text_content(self, _sel): return self.confirmation_text or ""

    async def close(self): self.closed = True


def _good_resume() -> dict:
    return {
        "name": "Jane Smith",
        "email": "jane@example.com",
        "phone": "+1-555-1234",
    }


def _good_args(tmp_path):
    return {
        "apply_url": "https://boards.greenhouse.io/acme/jobs/123#apply",
        "resume_file_path": str(tmp_path / "resume.pdf"),
        "parsed_resume": _good_resume(),
        "cover_letter_text": "Hello team, I'm excited to apply.",
    }


# ── Detection / helpers ────────────────────────────────────────────────────


def test_detect_ats_greenhouse():
    assert detect_ats("https://boards.greenhouse.io/acme/jobs/1") == "greenhouse"
    assert detect_ats("https://job-boards.greenhouse.io/acme/jobs/1") == "greenhouse"


def test_detect_ats_lever():
    assert detect_ats("https://jobs.lever.co/netflix/foo") == "lever"


def test_detect_ats_workday_unsupported():
    assert detect_ats("https://salesforce.wd1.myworkdayjobs.com/x") == "workday"


def test_detect_ats_unknown():
    assert detect_ats("https://example.com/apply") == "unknown"


def test_is_sensitive_visa_salary_demographics():
    assert _is_sensitive("Are you authorized to work")
    assert _is_sensitive("What is your current salary expectation?")
    assert _is_sensitive("Please select your gender")
    assert not _is_sensitive("How did you hear about us?")


def test_sync_run_raises():
    with pytest.raises(NotImplementedError):
        AtsFormFillTool()._run()


# ── Safety: default submit=False, returns artifact_token ───────────────────


@pytest.mark.asyncio
async def test_default_does_not_submit_and_returns_token(tmp_path):
    page = FakePage()

    async def factory(): return page

    tool = AtsFormFillTool()
    out = await tool._arun(
        **_good_args(tmp_path),
        _page_factory=factory,
        _artifact_dir=str(tmp_path / "artifacts"),
    )
    assert out["submitted"] is False
    assert out["ats"] == "greenhouse"
    assert "first_name" in out["filled_fields"]
    assert "last_name" in out["filled_fields"]
    assert "email" in out["filled_fields"]
    assert "resume" in out["filled_fields"]
    assert out["artifact_token"].startswith("ats-")
    assert out["screenshot_path"]
    assert page.clicks == []  # NEVER clicked submit


@pytest.mark.asyncio
async def test_workday_returns_unsupported_no_browser(tmp_path):
    tool = AtsFormFillTool()
    out = await tool._arun(
        apply_url="https://salesforce.wd1.myworkdayjobs.com/External/job/foo",
        resume_file_path="/tmp/x.pdf",
        parsed_resume=_good_resume(),
    )
    assert out["ats"] == "workday"
    assert out["error"] == "unsupported_ats"
    assert out["submitted"] is False


@pytest.mark.asyncio
async def test_unknown_ats_returns_unsupported_no_browser(tmp_path):
    tool = AtsFormFillTool()
    out = await tool._arun(
        apply_url="https://example.com/careers/apply",
        resume_file_path="/tmp/x.pdf",
        parsed_resume=_good_resume(),
    )
    assert out["error"] == "unsupported_ats"


# ── Submit gates ──────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_submit_true_without_token_refused(tmp_path):
    page = FakePage()

    async def factory(): return page

    tool = AtsFormFillTool()
    out = await tool._arun(
        **_good_args(tmp_path),
        submit=True,
        artifact_token=None,  # explicitly missing
        _page_factory=factory,
        _artifact_dir=str(tmp_path / "artifacts"),
    )
    assert out["submitted"] is False
    assert out.get("submit_refused") is True
    assert "artifact_token" in (out.get("reason") or "")
    assert page.clicks == []


@pytest.mark.asyncio
async def test_submit_true_with_token_succeeds(tmp_path):
    page = FakePage(confirmation_text="Application id: GH-123456")

    async def factory(): return page

    tool = AtsFormFillTool()
    args = _good_args(tmp_path)
    # First call to acquire token
    first = await tool._arun(**args,
                              _page_factory=factory,
                              _artifact_dir=str(tmp_path / "artifacts"))
    token = first["artifact_token"]
    # Second call with token → submit
    page2 = FakePage(confirmation_text="Application id: GH-123456")

    async def factory2(): return page2

    out = await tool._arun(
        **args, submit=True, artifact_token=token,
        _page_factory=factory2, _artifact_dir=str(tmp_path / "artifacts"),
    )
    assert out["submitted"] is True
    assert out["submission_id"] == "GH-123456"
    assert "button[type='submit'], input[type='submit']" in page2.clicks


@pytest.mark.asyncio
async def test_submit_refused_when_required_field_missing(tmp_path):
    page = FakePage()

    async def factory(): return page

    tool = AtsFormFillTool()
    bad_resume = {"name": "Jane Smith"}  # missing email!
    out = await tool._arun(
        apply_url="https://boards.greenhouse.io/acme/jobs/1#apply",
        resume_file_path=str(tmp_path / "resume.pdf"),
        parsed_resume=bad_resume,
        submit=True,
        artifact_token="ats-deadbeef1234567890",
        _page_factory=factory,
        _artifact_dir=str(tmp_path / "artifacts"),
    )
    assert out["submitted"] is False
    assert out.get("submit_refused") is True
    assert any(f["label"] == "email" for f in out["missing_fields"])
    assert page.clicks == []


@pytest.mark.asyncio
async def test_submit_refused_when_sensitive_custom_answer_present(tmp_path):
    page = FakePage()

    async def factory(): return page

    tool = AtsFormFillTool()
    out = await tool._arun(
        **_good_args(tmp_path),
        custom_answers={"Are you authorized to work in the US?": "Yes"},
        submit=True,
        artifact_token="ats-deadbeef1234567890",
        _page_factory=factory,
        _artifact_dir=str(tmp_path / "artifacts"),
    )
    assert out["submitted"] is False
    assert out.get("submit_refused") is True
    assert "human_review" in (out.get("reason") or "")


# ── Field mapping ─────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_lever_field_mapping(tmp_path):
    page = FakePage()

    async def factory(): return page

    tool = AtsFormFillTool()
    out = await tool._arun(
        apply_url="https://jobs.lever.co/netflix/cool-role",
        resume_file_path=str(tmp_path / "r.pdf"),
        parsed_resume=_good_resume(),
        _page_factory=factory,
        _artifact_dir=str(tmp_path / "artifacts"),
    )
    assert out["ats"] == "lever"
    assert "name" in out["filled_fields"]
    assert "email" in out["filled_fields"]
    assert page.filled["input[name='name']"] == "Jane Smith"


@pytest.mark.asyncio
async def test_greenhouse_uploads_resume_file(tmp_path):
    page = FakePage()

    async def factory(): return page

    tool = AtsFormFillTool()
    args = _good_args(tmp_path)
    out = await tool._arun(
        **args, _page_factory=factory,
        _artifact_dir=str(tmp_path / "artifacts"),
    )
    assert page.uploaded.get("input[type='file'][name*='resume']") == args["resume_file_path"]
    assert "resume" in out["filled_fields"]


@pytest.mark.asyncio
async def test_apply_url_validator_rejects_non_http(tmp_path):
    tool = AtsFormFillTool()
    with pytest.raises(Exception):  # pydantic ValidationError
        await tool._arun(
            apply_url="ftp://nope.example.com/apply",
            resume_file_path="/tmp/r.pdf",
            parsed_resume=_good_resume(),
        )
