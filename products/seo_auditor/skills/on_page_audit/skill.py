"""
products/seo-auditor — on-page-audit skill.

Phase 0 Slice 0c: per-page LLM analysis. For each page in an audit, ask the
LiteLLM proxy (rova-exec role -> gpt-4o-mini) for 3-8 structured findings,
parse with Pydantic, persist to <ext_schema>.findings.

Phase 1 Slice 1b: migrated off rova_agent.{db,llm} direct imports. DB and
LLM access flow through system.{db,llm}; the schema is interpolated from
PRODUCT.ext_schema via the `{schema}` placeholder.
"""

from __future__ import annotations

import json
import uuid
from typing import Any, Literal

import structlog
from pydantic import BaseModel, Field, ValidationError

from products.seo_auditor.product import PRODUCT
from system.db import acquire, query
from system.llm import llm_chat

logger = structlog.get_logger(__name__)


# ── Pydantic schema for the LLM response ─────────────────────────────────────

FindingCategory = Literal[
    "title",
    "meta_description",
    "headings",
    "content_depth",
    "internal_links",
    "keywords",
    "schema_markup",
]
FindingSeverity = Literal["critical", "high", "medium", "low", "info"]


class Finding(BaseModel):
    category: FindingCategory
    severity: FindingSeverity
    finding: str = Field(min_length=1)
    recommendation: str = Field(min_length=1)


class PageAudit(BaseModel):
    findings: list[Finding]


class PageAuditParseError(RuntimeError):
    """Raised when the LLM repeatedly returns un-parseable structured output for a page."""


# ── Synthetic identity for the host-side runner ──────────────────────────────
# llm_chat requires run_id + user_id headers (Langfuse trace + cost cap). Phase
# 0 runs from a CLI without auth, so we use a constant nil UUID for user_id (no
# row in user_llm_keys -> BYOK fall-through to the LiteLLM proxy) and a fresh
# UUIDv4 per skill invocation for run_id.
_NIL_UUID = "00000000-0000-0000-0000-000000000000"


# ── Prompt construction ──────────────────────────────────────────────────────

_SYSTEM_PROMPT = (
    "You are a senior SEO auditor. Analyse the supplied web page for on-page "
    "SEO issues. For each issue you find, output a finding with category, "
    "severity, a one-sentence finding description, and a one-sentence "
    "recommendation. Output JSON only. The categories you may use are: "
    "title, meta_description, headings, content_depth, internal_links, "
    "keywords, schema_markup. Severities are: critical, high, medium, low, "
    "info. Aim for 3 to 8 findings per page covering the most important "
    "issues. Do not fabricate problems that are not present."
)


def _user_prompt(page: dict[str, Any]) -> str:
    md = (page.get("markdown") or "")[:2000]
    return (
        "Return JSON of shape {\"findings\": [{\"category\": ..., "
        "\"severity\": ..., \"finding\": ..., \"recommendation\": ...}, ...]}. "
        "JSON only.\n\n"
        f"Page URL: {page.get('url')}\n"
        f"Title: {page.get('title') or '(none)'}\n"
        f"Meta description: {page.get('meta_description') or '(none)'}\n"
        f"H1: {page.get('h1') or '(none)'}\n"
        f"Word count: {page.get('word_count') or 0}\n"
        f"First 2000 chars of body markdown:\n---\n{md}\n---"
    )


async def _audit_one_page(
    *,
    page: dict[str, Any],
    run_id: str,
    model_role: str,
) -> PageAudit:
    """Call the LLM for one page; one retry on parse failure; raise on third strike."""
    messages = [
        {"role": "system", "content": _SYSTEM_PROMPT},
        {"role": "user", "content": _user_prompt(page)},
    ]

    last_err: Exception | None = None
    raw = ""
    for attempt in (1, 2, 3):
        raw = await llm_chat(
            PRODUCT,
            run_id=run_id,
            user_id=_NIL_UUID,
            role=model_role,
            messages=messages,
            max_tokens=1024,
            temperature=0.3,
            response_format={"type": "json_object"},
        )
        try:
            data = json.loads(raw)
            audit = PageAudit.model_validate(data)
        except (json.JSONDecodeError, ValidationError) as exc:
            last_err = exc
            logger.warning(
                "on_page_audit.parse_failed",
                page_url=page.get("url"),
                attempt=attempt,
                err=str(exc)[:300],
                raw_head=raw[:200],
            )
            continue
        return audit

    raise PageAuditParseError(
        f"Failed to parse on-page-audit JSON for {page.get('url')!r} after 3 attempts: {last_err}"
    )


# ── Skill entrypoint ─────────────────────────────────────────────────────────

async def run(inputs: dict[str, Any]) -> dict[str, Any]:
    """
    Args:
      inputs.audit_id:    <ext_schema>.audits.id (required)
      inputs.model_role:  LiteLLM role group (default 'rova-exec')

    Returns:
      {"audit_id": str, "findings_count": int, "pages_analyzed": int}
    """
    audit_id = inputs["audit_id"]
    model_role = inputs.get("model_role", "rova-exec")
    run_id = str(uuid.uuid4())

    page_rows = await query(
        PRODUCT,
        """
        SELECT id, url, title, meta_description, h1, word_count, markdown
          FROM {schema}.pages
         WHERE audit_id = $1::uuid
         ORDER BY fetched_at
        """,
        audit_id,
    )

    if not page_rows:
        logger.warning("on_page_audit.no_pages", audit_id=audit_id)
        return {"audit_id": audit_id, "findings_count": 0, "pages_analyzed": 0}

    logger.info(
        "on_page_audit.starting",
        audit_id=audit_id,
        run_id=run_id,
        model_role=model_role,
        page_count=len(page_rows),
    )

    findings_total = 0
    pages_analyzed = 0

    for page_row in page_rows:
        page = dict(page_row)
        try:
            audit = await _audit_one_page(
                page=page,
                run_id=run_id,
                model_role=model_role,
            )
        except PageAuditParseError:
            # Stuck-loop guard: surface, do not swallow.
            logger.exception(
                "on_page_audit.stuck_loop",
                audit_id=audit_id,
                page_id=str(page["id"]),
                page_url=page["url"],
            )
            raise

        async with acquire(PRODUCT) as conn:
            async with conn.transaction():
                for f in audit.findings:
                    await conn.execute(
                        f"""
                        INSERT INTO {PRODUCT.ext_schema}.findings
                          (audit_id, page_id, category, severity, finding, recommendation)
                        VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6)
                        """,
                        audit_id,
                        str(page["id"]),
                        f.category,
                        f.severity,
                        f.finding,
                        f.recommendation,
                    )
        findings_total += len(audit.findings)
        pages_analyzed += 1
        logger.info(
            "on_page_audit.page_done",
            audit_id=audit_id,
            page_url=page["url"],
            findings=len(audit.findings),
            findings_total=findings_total,
            pages_done=pages_analyzed,
        )

    logger.info(
        "on_page_audit.complete",
        audit_id=audit_id,
        run_id=run_id,
        findings_total=findings_total,
        pages_analyzed=pages_analyzed,
    )
    return {
        "audit_id": audit_id,
        "findings_count": findings_total,
        "pages_analyzed": pages_analyzed,
    }
