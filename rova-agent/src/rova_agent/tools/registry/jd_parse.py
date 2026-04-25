"""
rova_agent.tools.registry.jd_parse — T-CODER-02 jd_parse tool.

Fetches a job posting URL (or accepts pre-supplied jd_text) and returns
structured JD fields (title/company/location/remote/level/salary/skills/...).
LLM coercion runs through rova_agent.llm.llm_chat (role=rova-classify).

Robust to:
  - Malformed LLM JSON       → {schema_version, raw_text, ok: False, reason}
  - HTTP non-200 / fetch err → {schema_version, raw_text, ok: False, reason}
  - Both jd_text+url given   → ValidationError at args parsing
  - Neither given            → ValidationError at args parsing

Sync _run is intentionally unimplemented; tool is async-only.
"""

from __future__ import annotations

import json
import re
from typing import Any, Type

import httpx
import structlog
from bs4 import BeautifulSoup
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field, model_validator

# Top-level import so tests can patch this name on the module.
from rova_agent.llm import llm_chat  # noqa: F401 — patched in tests

logger = structlog.get_logger(__name__)

SCHEMA_VERSION = "v1"

_SYSTEM_PROMPT = (
    "You extract structured fields from a job description. "
    "Return ONLY a single JSON object (no markdown, no commentary) with keys: "
    "title (string), company (string), location (string), "
    "remote_mode (one of: remote|hybrid|onsite|unknown), "
    "level (one of: entry|mid|senior|staff|principal|unknown), "
    'salary (object {min: int|null, max: int|null, currency: "USD"|null}), '
    "required_skills (array of short lowercase strings), "
    "nice_to_have (array of short lowercase strings), "
    "responsibilities (array of short strings). "
    "If a field is unknown, use null (or empty list / 'unknown' enum). "
    "Salary numbers must be annual integers (e.g. '$160k' -> 160000)."
)


class JdParseArgs(BaseModel):
    """Validated args for jd_parse — exactly one of jd_text or url must be supplied."""

    jd_text: str | None = Field(
        default=None,
        description="Pre-fetched JD plaintext. Mutually exclusive with `url`.",
    )
    url: str | None = Field(
        default=None,
        description="HTTP(S) URL of the job posting. Mutually exclusive with `jd_text`.",
    )

    @model_validator(mode="after")
    def _exactly_one(self) -> "JdParseArgs":
        has_text = bool(self.jd_text and self.jd_text.strip())
        has_url = bool(self.url and self.url.strip())
        if has_text and has_url:
            raise ValueError("Provide exactly one of jd_text or url, not both.")
        if not has_text and not has_url:
            raise ValueError("Provide exactly one of jd_text or url.")
        return self


def _strip_html(html: str) -> str:
    """BeautifulSoup-strip an HTML page to readable plaintext."""
    soup = BeautifulSoup(html, "html.parser")
    for tag in soup(["script", "style", "noscript", "svg", "head"]):
        tag.decompose()
    text = soup.get_text(separator="\n")
    # Collapse excess whitespace
    lines = [ln.strip() for ln in text.splitlines()]
    return "\n".join(ln for ln in lines if ln)


def _extract_json(s: str) -> dict[str, Any]:
    """Best-effort JSON object extraction from an LLM completion."""
    s = s.strip()
    # Strip markdown fences if present
    if s.startswith("```"):
        s = re.sub(r"^```(?:json)?\s*", "", s)
        s = re.sub(r"\s*```\s*$", "", s)
    # Direct parse
    try:
        obj = json.loads(s)
        if isinstance(obj, dict):
            return obj
    except Exception:
        pass
    # Greedy first-{...}-last brace extraction
    first = s.find("{")
    last = s.rfind("}")
    if first != -1 and last > first:
        try:
            obj = json.loads(s[first : last + 1])
            if isinstance(obj, dict):
                return obj
        except Exception:
            pass
    raise ValueError("LLM did not return a JSON object")


def _normalise_salary(raw: Any) -> dict[str, Any]:
    """Coerce salary into {min, max, currency} with int|None fields."""
    if not isinstance(raw, dict):
        return {"min": None, "max": None, "currency": None}
    smin = raw.get("min")
    smax = raw.get("max")
    cur = raw.get("currency")

    def _to_int(v: Any) -> int | None:
        if v is None:
            return None
        if isinstance(v, bool):
            return None
        if isinstance(v, (int, float)):
            return int(v)
        if isinstance(v, str):
            s = v.strip().lower().replace(",", "").replace("$", "")
            mult = 1
            if s.endswith("k"):
                mult = 1_000
                s = s[:-1]
            elif s.endswith("m"):
                mult = 1_000_000
                s = s[:-1]
            try:
                return int(float(s) * mult)
            except Exception:
                return None
        return None

    return {
        "min": _to_int(smin),
        "max": _to_int(smax),
        "currency": cur if isinstance(cur, str) and cur else None,
    }


def _normalise_list(raw: Any) -> list[str]:
    """Coerce to a list of stripped non-empty strings."""
    if not isinstance(raw, list):
        return []
    out: list[str] = []
    for item in raw:
        if isinstance(item, str):
            s = item.strip()
            if s:
                out.append(s)
    return out


_REMOTE_VALUES = {"remote", "hybrid", "onsite", "unknown"}
_LEVEL_VALUES = {"entry", "mid", "senior", "staff", "principal", "unknown"}


def _coerce_enum(value: Any, allowed: set[str]) -> str:
    if isinstance(value, str) and value.strip().lower() in allowed:
        return value.strip().lower()
    return "unknown"


def _build_payload(parsed: dict[str, Any], raw_text: str) -> dict[str, Any]:
    return {
        "schema_version": SCHEMA_VERSION,
        "title": parsed.get("title") if isinstance(parsed.get("title"), str) else None,
        "company": parsed.get("company") if isinstance(parsed.get("company"), str) else None,
        "location": parsed.get("location") if isinstance(parsed.get("location"), str) else None,
        "remote_mode": _coerce_enum(parsed.get("remote_mode"), _REMOTE_VALUES),
        "level": _coerce_enum(parsed.get("level"), _LEVEL_VALUES),
        "salary": _normalise_salary(parsed.get("salary")),
        "required_skills": _normalise_list(parsed.get("required_skills")),
        "nice_to_have": _normalise_list(parsed.get("nice_to_have")),
        "responsibilities": _normalise_list(parsed.get("responsibilities")),
        "raw_text": raw_text,
        "ok": True,
    }


def _error_payload(raw_text: str, reason: str) -> dict[str, Any]:
    return {
        "schema_version": SCHEMA_VERSION,
        "raw_text": raw_text,
        "ok": False,
        "reason": reason,
    }


class Tool(BaseTool):
    """
    Fetch a job posting URL (or accept pre-fetched text) and return structured JD fields.

    Exactly one of `jd_text` or `url` must be supplied. URL path strips HTML via
    BeautifulSoup before LLM coercion. Async-only.
    """

    name: str = "jd_parse"
    description: str = (
        "Parse a job description (URL or text) into structured JD fields."
    )
    args_schema: Type[BaseModel] = JdParseArgs

    category: str = "registry"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError("async-only")

    async def _arun(  # type: ignore[override]
        self,
        jd_text: str | None = None,
        url: str | None = None,
        *,
        run_id: str = "jd-parse-anon",
        user_id: str = "jd-parse-anon",
        **kwargs: Any,
    ) -> dict[str, Any]:
        # Re-validate via Pydantic (the agent runtime already validates, but
        # direct ainvoke callers may bypass — keep this defensive).
        JdParseArgs(jd_text=jd_text, url=url)

        # 1. Acquire raw_text — either via HTTP fetch + strip, or directly.
        raw_text: str
        if url:
            try:
                async with httpx.AsyncClient(
                    timeout=30.0,
                    follow_redirects=True,
                    headers={"User-Agent": "Mozilla/5.0 (compatible; RovaAgent/1.0)"},
                ) as client:
                    response = await client.get(url)
            except Exception as exc:
                logger.warning("jd_parse.fetch_failed", url=url, error=str(exc))
                return _error_payload("", f"fetch failed: {exc}")

            if response.status_code != 200:
                logger.warning(
                    "jd_parse.fetch_non_200",
                    url=url,
                    status=response.status_code,
                )
                return _error_payload(
                    "",
                    f"http {response.status_code}",
                )

            html = response.text or ""
            try:
                raw_text = _strip_html(html)
            except Exception as exc:
                logger.warning("jd_parse.strip_failed", error=str(exc))
                return _error_payload(html, f"strip failed: {exc}")
        else:
            assert jd_text is not None  # narrowed by validator
            raw_text = jd_text

        if not raw_text.strip():
            return _error_payload(raw_text, "empty raw_text")

        # 2. LLM coerce.
        truncated = raw_text[:12_000]  # keep prompt bounded
        try:
            content = await llm_chat(
                run_id=run_id,
                user_id=user_id,
                role="rova-classify",
                messages=[
                    {"role": "system", "content": _SYSTEM_PROMPT},
                    {"role": "user", "content": truncated},
                ],
                max_tokens=1200,
                temperature=0.1,
            )
        except Exception as exc:
            logger.error("jd_parse.llm_failed", error=str(exc))
            return _error_payload(raw_text, f"llm call failed: {exc}")

        try:
            parsed = _extract_json(content)
        except Exception as exc:
            logger.warning(
                "jd_parse.malformed_json",
                error=str(exc),
                preview=content[:200] if isinstance(content, str) else "",
            )
            return _error_payload(raw_text, f"malformed llm json: {exc}")

        payload = _build_payload(parsed, raw_text)
        logger.info(
            "jd_parse.done",
            via="url" if url else "text",
            title=payload.get("title"),
            company=payload.get("company"),
        )
        return payload


__all__ = ["Tool", "JdParseArgs"]
