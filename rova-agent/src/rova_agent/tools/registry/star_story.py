"""
rova_agent.tools.registry.star_story — STAR story generator + persister.

Accepts an interview-evaluation context (typically a question + a draft answer
from a mock-interview run) and produces 1–2 STAR stories via LiteLLM. Each
story is upserted into `pattern_bank` with pattern_type='star_story' and
source_run_id set to the current agent run.

`pattern_bank` is owned by Fleet CORE migration 035. When the table doesn't
exist yet the tool returns `{"ok": False, "error": "pattern_bank_pending"}`
without raising — agents and the matching UI degrade gracefully.

Each story payload shape:
    {
      "title":       str,
      "situation":   str,
      "task":        str,
      "action":      str,
      "result":      str,
      "reflection":  str,
      "tags":        list[str],
    }
"""

from __future__ import annotations

import json
import os
from typing import Any, Type

import asyncpg
import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

from rova_agent.llm import llm_chat

logger = structlog.get_logger(__name__)


_PROMPT = """You are a senior interview coach. From the following candidate answer
draft, extract 1–2 high-quality STAR stories. Output STRICT JSON: an array
of objects, each with keys: title, situation, task, action, result,
reflection, tags (array of strings). Reflection is one sentence on what the
candidate would do differently next time. NO prose outside the JSON."""


class StarStoryArgs(BaseModel):
    """Validated arguments for star_story."""

    user_id: str = Field(..., description="Owning user UUID.")
    run_id: str | None = Field(default=None, description="Originating agent_runs.id.")
    question: str = Field(..., description="Interview question being answered.")
    draft_answer: str = Field(..., description="Candidate's draft answer text.")
    tags: list[str] | None = Field(
        default=None,
        description="Optional caller-supplied tags merged into each story.",
    )


async def _persist_stories(
    user_id: str, run_id: str | None, stories: list[dict[str, Any]]
) -> dict[str, Any]:
    dsn = os.environ.get("SUPABASE_DATABASE_URL")
    if not dsn:
        return {"ok": False, "error": "no_supabase_database_url"}

    inserted = 0
    conn = await asyncpg.connect(dsn)
    try:
        for s in stories:
            try:
                await conn.execute(
                    """
                    INSERT INTO public.pattern_bank
                        (user_id, pattern_type, payload, source_run_id)
                    VALUES ($1, 'star_story', $2::jsonb, $3)
                    """,
                    user_id,
                    json.dumps(s),
                    run_id,
                )
                inserted += 1
            except asyncpg.UndefinedTableError:
                # Fleet CORE migration 035 not applied yet.
                return {"ok": False, "error": "pattern_bank_pending"}
            except Exception as exc:  # pragma: no cover
                logger.warning("star_story.insert_failed", error=str(exc))
    finally:
        await conn.close()
    return {"ok": True, "inserted": inserted}


class Tool(BaseTool):
    """Generate STAR stories via LiteLLM and persist into pattern_bank."""

    name: str = "star_story"
    description: str = (
        "Extract STAR stories from a question + draft answer; upsert into "
        "pattern_bank for re-use during interview prep."
    )
    args_schema: Type[BaseModel] = StarStoryArgs

    category: str = "career"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> Any:  # type: ignore[override]
        raise NotImplementedError("star_story is async-only; call via ainvoke().")

    async def _arun(
        self,
        user_id: str,
        question: str,
        draft_answer: str,
        run_id: str | None = None,
        tags: list[str] | None = None,
        **kwargs: Any,
    ) -> dict:
        # Generate via LiteLLM. llm_chat is the OSS-self-host gateway helper
        # already used everywhere else in rova-agent.
        try:
            raw = await llm_chat(
                messages=[
                    {"role": "system", "content": _PROMPT},
                    {
                        "role": "user",
                        "content": f"Question: {question}\n\nAnswer:\n{draft_answer}",
                    },
                ],
                role="rova-exec",
                user_id=user_id,
                run_id=run_id or "star_story",
                temperature=0.3,
                max_tokens=900,
            )
        except Exception as exc:
            logger.warning("star_story.llm_failed", error=str(exc))
            return {"ok": False, "error": f"llm_error:{type(exc).__name__}"}

        try:
            parsed = json.loads(raw)
            if not isinstance(parsed, list):
                raise ValueError("expected JSON array")
        except Exception as exc:
            logger.warning("star_story.parse_failed", error=str(exc), raw=raw[:200])
            return {"ok": False, "error": "llm_output_not_json"}

        stories: list[dict[str, Any]] = []
        for s in parsed[:2]:  # cap at 2 per call
            if not isinstance(s, dict):
                continue
            stories.append(
                {
                    "title": str(s.get("title", "")).strip(),
                    "situation": str(s.get("situation", "")).strip(),
                    "task": str(s.get("task", "")).strip(),
                    "action": str(s.get("action", "")).strip(),
                    "result": str(s.get("result", "")).strip(),
                    "reflection": str(s.get("reflection", "")).strip(),
                    "tags": list(
                        {*(s.get("tags") or []), *(tags or [])}
                    ),
                }
            )
        if not stories:
            return {"ok": False, "error": "no_valid_stories"}

        persisted = await _persist_stories(user_id, run_id, stories)
        return {"stories": stories, **persisted}


__all__ = ["Tool", "StarStoryArgs"]
