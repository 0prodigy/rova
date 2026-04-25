"""
rova_agent.tools.memory.skill_recall — SkillRecallTool (B4).

Semantic skill lookup: searches BOTH skill_library (user-scoped) AND
cross_user_skills (global, no user filter), UNIONed and sorted by similarity.

Embedding via rova_agent.embeddings (text-embedding-3-small, 1536-dim).
Both tables use vector(1536) per migration 026.

RLS:
  - skill_library: RLS policy "skill_library_user_isolation" — user sees only
    their own rows. The WHERE user_id = $2 in SQL is belt-and-suspenders.
  - cross_user_skills: RLS policy "cross_user_skills_read_authenticated" —
    all authenticated users can read (no user filter needed).

Returns JSON list of:
  {skill_id, source: 'user'|'global', title, plan_template,
   required_tools, similarity, success_count}
"""

from __future__ import annotations

import json
from typing import Any, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

# Top-level imports so tests can patch these names at the module level
from rova_agent.embeddings import embed  # noqa: F401 — patched in tests
from rova_agent.db import get_pool  # noqa: F401 — patched in tests

logger = structlog.get_logger(__name__)


class SkillRecallArgs(BaseModel):
    """Validated args for skill_recall."""

    goal_text: str = Field(..., description="Goal or intent description to match against skills.")
    user_id: str = Field(..., description="Rova user UUID (includes user-private skills).")
    goal_type: str | None = Field(
        default=None,
        description="Optional goal type filter (e.g. 'career.job_apply'). Filters skill_library only.",
    )
    limit: int = Field(default=3, ge=1, le=10, description="Max skills to return (1–10).")


class SkillRecallTool(BaseTool):
    """
    Recall relevant skills from user's skill library and the global (cross-user) pool.

    Searches both skill_library (user-private) and cross_user_skills (global) by
    semantic similarity. Returns the top matching skills with their plan templates.
    Use this at goal-planning time to reuse proven patterns.
    """

    name: str = "skill_recall"
    description: str = (
        "Find skills (reusable plan templates) relevant to the current goal. "
        "Searches both the user's private skill library and the global skill pool. "
        "Returns JSON list of {skill_id, source, title, plan_template, "
        "required_tools, similarity, success_count}."
    )
    args_schema: Type[BaseModel] = SkillRecallArgs

    category: str = "memory"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> str:
        raise NotImplementedError("SkillRecallTool is async-only; use ainvoke.")

    async def _arun(
        self,
        goal_text: str,
        user_id: str,
        goal_type: str | None = None,
        limit: int = 3,
        **kwargs: Any,
    ) -> str:
        try:
            vector = await embed(goal_text)
        except ValueError as exc:
            logger.warning("skill_recall.embed_failed", error=str(exc))
            return json.dumps({"error": str(exc)})
        except Exception as exc:
            logger.error("skill_recall.embed_error", error=str(exc))
            return json.dumps({"error": f"Embedding failed: {exc}"})

        vector_str = "[" + ",".join(str(v) for v in vector) + "]"

        # Optional goal_type filter for user skills
        goal_type_clause = "AND sl.goal_type = $3" if goal_type else ""
        goal_type_param = goal_type if goal_type else None

        # UNION: user-scoped skill_library + global cross_user_skills
        # Both ordered by cosine distance; re-sorted after UNION by similarity DESC.
        query = f"""
            SELECT
                skill_id,
                source,
                title,
                plan_template,
                required_tools,
                similarity,
                success_count
            FROM (
                -- User-private skills
                SELECT
                    sl.id          AS skill_id,
                    'user'         AS source,
                    sl.title,
                    sl.plan_template,
                    sl.required_tools,
                    1 - (sl.embedding <=> $1::vector) AS similarity,
                    sl.success_count
                FROM skill_library sl
                WHERE sl.user_id = $2::uuid
                  AND sl.embedding IS NOT NULL
                  {goal_type_clause}

                UNION ALL

                -- Global promoted skills (no user filter — cross-user)
                SELECT
                    cs.id          AS skill_id,
                    'global'       AS source,
                    cs.title,
                    cs.plan_template,
                    cs.required_tools,
                    1 - (cs.embedding <=> $1::vector) AS similarity,
                    cs.adoption_count                  AS success_count
                FROM cross_user_skills cs
                WHERE cs.embedding IS NOT NULL
            ) combined
            ORDER BY similarity DESC
            LIMIT ${"4" if goal_type else "3"}
        """

        # Build params list
        params: list[Any] = [vector_str, user_id]
        if goal_type:
            params.append(goal_type)
        params.append(limit)

        # Rebuild query with correct positional params
        if goal_type:
            final_query = f"""
                SELECT
                    skill_id, source, title, plan_template,
                    required_tools, similarity, success_count
                FROM (
                    SELECT
                        sl.id          AS skill_id,
                        'user'         AS source,
                        sl.title,
                        sl.plan_template,
                        sl.required_tools,
                        1 - (sl.embedding <=> $1::vector) AS similarity,
                        sl.success_count
                    FROM skill_library sl
                    WHERE sl.user_id = $2::uuid
                      AND sl.embedding IS NOT NULL
                      AND sl.goal_type = $3
                    UNION ALL
                    SELECT
                        cs.id          AS skill_id,
                        'global'       AS source,
                        cs.title,
                        cs.plan_template,
                        cs.required_tools,
                        1 - (cs.embedding <=> $1::vector) AS similarity,
                        cs.adoption_count
                    FROM cross_user_skills cs
                    WHERE cs.embedding IS NOT NULL
                ) combined
                ORDER BY similarity DESC
                LIMIT $4
            """
            params = [vector_str, user_id, goal_type, limit]
        else:
            final_query = """
                SELECT
                    skill_id, source, title, plan_template,
                    required_tools, similarity, success_count
                FROM (
                    SELECT
                        sl.id          AS skill_id,
                        'user'         AS source,
                        sl.title,
                        sl.plan_template,
                        sl.required_tools,
                        1 - (sl.embedding <=> $1::vector) AS similarity,
                        sl.success_count
                    FROM skill_library sl
                    WHERE sl.user_id = $2::uuid
                      AND sl.embedding IS NOT NULL
                    UNION ALL
                    SELECT
                        cs.id          AS skill_id,
                        'global'       AS source,
                        cs.title,
                        cs.plan_template,
                        cs.required_tools,
                        1 - (cs.embedding <=> $1::vector) AS similarity,
                        cs.adoption_count
                    FROM cross_user_skills cs
                    WHERE cs.embedding IS NOT NULL
                ) combined
                ORDER BY similarity DESC
                LIMIT $3
            """
            params = [vector_str, user_id, limit]

        try:
            pool = await get_pool()  # type: ignore[misc]
            async with pool.acquire() as conn:
                rows = await conn.fetch(final_query, *params)
        except Exception as exc:
            logger.error("skill_recall.db_error", error=str(exc))
            return json.dumps({"error": f"DB query failed: {exc}"})

        results = []
        for row in rows:
            results.append(
                {
                    "skill_id": str(row["skill_id"]),
                    "source": row["source"],
                    "title": row["title"],
                    "plan_template": dict(row["plan_template"]) if row["plan_template"] else {},
                    "required_tools": list(row["required_tools"]) if row["required_tools"] else [],
                    "similarity": round(float(row["similarity"]), 4),
                    "success_count": int(row["success_count"]),
                }
            )

        # Log embedding usage (best-effort)
        await _record_embedding_usage(user_id=user_id, content=goal_text)

        logger.info(
            "skill_recall.done",
            user_id=user_id,
            goal_type=goal_type,
            returned=len(results),
        )
        return json.dumps(results)


async def _record_embedding_usage(*, user_id: str, content: str) -> None:
    """Log embedding cost to usage_events. Best-effort — non-blocking."""
    try:
        from rova_agent.observability.cost import record_usage

        pool = await get_pool()  # type: ignore[misc]
        # text-embedding-3-small pricing: ~$0.02 per 1M tokens
        # Approximate: 1 token ≈ 4 chars
        prompt_tokens = max(1, len(content) // 4)
        await record_usage(
            user_id=user_id,
            model="text-embedding-3-small",
            provider="openai",
            prompt_tokens=prompt_tokens,
            completion_tokens=0,
            category="embedding",
            pool=pool,
        )
    except Exception as exc:
        logger.warning("skill_recall.cost_record_failed", error=str(exc))
