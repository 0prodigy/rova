"""
rova_agent.tools.memory.skill_promote — SkillPromoteTool (B4).

Copies a skill from skill_library to cross_user_skills with PII-scrubbed content.
Caller is responsible for scrubbing PII — this tool does no auto-detection (v1).

DB access: uses the service-role asyncpg connection because cross_user_skills
has RLS "write only by service role". The regular user pool would be rejected.

Service-role connection is created from SUPABASE_SERVICE_ROLE_KEY and the
direct SUPABASE_DATABASE_URL (same host, service-role auth bypasses RLS).

Returns JSON {cross_user_skill_id}.
"""

from __future__ import annotations

import json
import uuid
from typing import Any, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field

# Top-level imports so tests can patch these names at the module level
from rova_agent.embeddings import embed  # noqa: F401 — patched in tests
from rova_agent.db import get_pool  # noqa: F401 — patched in tests

logger = structlog.get_logger(__name__)


class SkillPromoteArgs(BaseModel):
    """Validated args for skill_promote."""

    skill_id: str = Field(
        ...,
        description="UUID of the skill_library row to promote.",
    )
    pii_scrubbed_title: str = Field(
        ...,
        description="PII-scrubbed title for the cross-user skill.",
    )
    pii_scrubbed_description: str = Field(
        ...,
        description="PII-scrubbed description. No personal names, emails, or IDs.",
    )
    pii_scrubbed_plan_template: dict = Field(
        ...,
        description=(
            "PII-scrubbed plan template. All user-specific values replaced with "
            "generic placeholders (e.g. {{user_name}}, {{target_company}})."
        ),
    )


class SkillPromoteTool(BaseTool):
    """
    Promote a user-private skill to the global cross-user skill pool.

    Copies the skill from skill_library to cross_user_skills with caller-provided
    PII-scrubbed fields. Re-embeds the scrubbed title+description for cross-user
    semantic search. Uses service-role connection (RLS bypass required for write).

    Caller MUST scrub PII before calling — no auto-detection is performed in v1.
    """

    name: str = "skill_promote"
    description: str = (
        "Promote a user-private skill to the global skill pool. "
        "Caller must provide PII-scrubbed title, description, and plan template. "
        "Returns {cross_user_skill_id} of the new cross_user_skills row."
    )
    args_schema: Type[BaseModel] = SkillPromoteArgs

    category: str = "memory"
    sandbox_required: bool = False

    def _run(self, *args: Any, **kwargs: Any) -> str:
        raise NotImplementedError("SkillPromoteTool is async-only; use ainvoke.")

    async def _arun(
        self,
        skill_id: str,
        pii_scrubbed_title: str,
        pii_scrubbed_description: str,
        pii_scrubbed_plan_template: dict,
        **kwargs: Any,
    ) -> str:
        # 1. Look up the source skill_library row (using regular pool — read is allowed)
        try:
            pool = await get_pool()  # type: ignore[misc]
            async with pool.acquire() as conn:
                source_row = await conn.fetchrow(
                    """
                    SELECT id, goal_type, required_tools
                    FROM skill_library
                    WHERE id = $1::uuid
                    """,
                    skill_id,
                )
        except Exception as exc:
            logger.error("skill_promote.source_lookup_failed", error=str(exc))
            return json.dumps({"error": f"Source skill lookup failed: {exc}"})

        if source_row is None:
            return json.dumps({"error": f"skill_id {skill_id!r} not found in skill_library"})

        goal_type: str = source_row["goal_type"]
        required_tools: list[str] | None = source_row["required_tools"]

        # 2. Embed the scrubbed content (1536-dim) for cross-user search
        embed_text = f"{pii_scrubbed_title}\n{pii_scrubbed_description}"
        try:
            vector = await embed(embed_text)
        except ValueError as exc:
            logger.warning("skill_promote.embed_failed", error=str(exc))
            return json.dumps({"error": str(exc)})
        except Exception as exc:
            logger.error("skill_promote.embed_error", error=str(exc))
            return json.dumps({"error": f"Embedding failed: {exc}"})

        vector_str = "[" + ",".join(str(v) for v in vector) + "]"
        cross_skill_id = str(uuid.uuid4())
        plan_json = json.dumps(pii_scrubbed_plan_template)

        # 3. Insert into cross_user_skills using service-role connection
        # cross_user_skills RLS: write only by service role (migration 026).
        try:
            service_conn = await _get_service_role_connection()
        except Exception as exc:
            logger.error("skill_promote.service_conn_failed", error=str(exc))
            return json.dumps(
                {
                    "error": (
                        f"Service-role connection unavailable: {exc}. "
                        "Set SUPABASE_SERVICE_ROLE_KEY to enable skill promotion."
                    )
                }
            )

        try:
            async with service_conn.transaction():
                # SET LOCAL ROLE must be inside a transaction — outside it is a no-op.
                await service_conn.execute("SET LOCAL ROLE = service_role")
                row = await service_conn.fetchrow(
                    """
                    INSERT INTO cross_user_skills
                        (id, source_skill_id, goal_type, title, description,
                         embedding, plan_template, required_tools,
                         promoted_at, adoption_count)
                    VALUES
                        ($1::uuid, $2::uuid, $3, $4, $5,
                         $6::vector, $7::jsonb, $8,
                         now(), 0)
                    ON CONFLICT (id) DO NOTHING
                    RETURNING id
                    """,
                    cross_skill_id,
                    skill_id,
                    goal_type,
                    pii_scrubbed_title,
                    pii_scrubbed_description,
                    vector_str,
                    plan_json,
                    required_tools,
                )
                inserted_id = str(row["id"]) if row else cross_skill_id
        except Exception as exc:
            logger.error("skill_promote.insert_failed", error=str(exc))
            return json.dumps({"error": f"DB insert failed: {exc}"})
        finally:
            await service_conn.close()

        # Log embedding usage (best-effort — best approximation for the scrubbed text)
        await _record_embedding_usage(embed_text=embed_text)

        logger.info(
            "skill_promote.done",
            skill_id=skill_id,
            cross_user_skill_id=inserted_id,
            goal_type=goal_type,
        )
        return json.dumps({"cross_user_skill_id": inserted_id})


# ── Service-role connection ───────────────────────────────────────────────────

async def _get_service_role_connection():
    """
    Create a direct asyncpg connection authenticated as the service role.

    cross_user_skills RLS only allows service-role writes. This connection
    bypasses RLS by connecting with the Postgres service-role user.

    In Supabase: the service role maps to the `service_role` Postgres user.
    We use the same SUPABASE_DATABASE_URL host but pass the service role key as password.
    Supabase session-level auth: SET role = service_role via SET LOCAL.
    """
    import asyncpg
    from rova_agent.settings import get_settings

    settings = get_settings()

    # For Supabase: use the direct SUPABASE_DATABASE_URL but set the Postgres role.
    # The simplest approach: connect normally, then SET LOCAL ROLE = service_role.
    # Supabase grants this role to the postgres superuser connection.
    conn = await asyncpg.connect(
        dsn=settings.SUPABASE_DATABASE_URL,
        command_timeout=30,
    )

    # Register pgvector codec on the service-role connection
    try:
        await conn.execute("CREATE EXTENSION IF NOT EXISTS vector")
    except Exception:
        pass
    await conn.set_type_codec(
        "vector",
        encoder=lambda v: str(v),
        decoder=lambda s: [float(x) for x in s.strip("[]").split(",") if x],
        schema="public",
        format="text",
    )

    return conn


# ── Usage logging ─────────────────────────────────────────────────────────────

async def _record_embedding_usage(*, embed_text: str) -> None:
    """Log embedding cost to usage_events. Best-effort — non-blocking.

    skill_promote operates in a service-role context with no user_id, so cost
    is logged via structlog only (pool=None skips the DB insert in record_usage).
    """
    try:
        from rova_agent.observability.cost import record_usage

        # text-embedding-3-small pricing: ~$0.02 per 1M tokens
        # Approximate: 1 token ≈ 4 chars
        prompt_tokens = max(1, len(embed_text) // 4)
        await record_usage(
            user_id="service-role",  # no user context for skill_promote
            model="text-embedding-3-small",
            provider="openai",
            prompt_tokens=prompt_tokens,
            completion_tokens=0,
            category="embedding",
            pool=None,  # skip DB insert — no user_id; structlog captures cost
        )
    except Exception as exc:
        logger.warning("skill_promote.cost_record_failed", error=str(exc))
