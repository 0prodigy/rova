"""
GET /tools — List all active tools (consumed by F7 skill browser).

Returns: [{name, description, args_schema_json, sandbox_required, version, category}]

Tools are sourced from the static TOOLS list (rova_agent.tools.TOOLS).
The tool_registry DB table acts as a metadata sidecar: per-row, we look up
sandbox_required, version, category, and whether the tool is disabled
(disabled_at IS NOT NULL → excluded from response).

One OTel span per request via FastAPI auto-instrumentation (ADR-028).
Auth: Supabase session via getAuthUser is enforced at the gateway/middleware
layer; this route is read-only and safe for authenticated users.
"""

from __future__ import annotations

from typing import Any

import structlog
from fastapi import APIRouter

from rova_agent.tools import get_tools

logger = structlog.get_logger(__name__)

router = APIRouter()


@router.get("/tools", tags=["tools"])
async def list_tools() -> list[dict[str, Any]]:
    """
    Return all active tools with metadata from the DB sidecar.

    Tools in the static TOOLS list that have a row in tool_registry with
    disabled_at IS NOT NULL are excluded from the response.
    Tools with no DB row are included (metadata defaults used).
    """
    tools = get_tools()
    tool_names = [t.name for t in tools]

    # Fetch metadata sidecar from tool_registry for matching tool names
    db_metadata: dict[str, dict[str, Any]] = {}
    excluded_names: set[str] = set()

    try:
        from rova_agent.db import get_pool

        pool = await get_pool()
        async with pool.acquire() as conn:
            rows = await conn.fetch(
                """
                SELECT name, version, category, sandbox_required, disabled_at
                FROM tool_registry
                WHERE name = ANY($1::text[])
                """,
                tool_names,
            )
        for row in rows:
            name = row["name"]
            if row["disabled_at"] is not None:
                excluded_names.add(name)
            else:
                db_metadata[name] = {
                    "version": row["version"],
                    "category": row["category"],
                    "sandbox_required": row["sandbox_required"],
                }
    except Exception as exc:
        logger.warning("routes.tools.db_metadata_unavailable", error=str(exc))
        # Gracefully degrade: return all tools without DB metadata

    result = []
    for tool in tools:
        if tool.name in excluded_names:
            continue

        # args_schema_json: use Pydantic's model_json_schema() if available
        try:
            schema = tool.args_schema.model_json_schema() if tool.args_schema else {}
        except Exception:
            schema = {}

        meta = db_metadata.get(tool.name, {})

        # Fall back to tool-level attributes for metadata fields
        sandbox_required = meta.get(
            "sandbox_required",
            getattr(tool, "sandbox_required", False),
        )
        version = meta.get("version", "1.0.0")
        category = meta.get("category", getattr(tool, "category", "custom"))

        result.append({
            "name": tool.name,
            "description": tool.description,
            "args_schema_json": schema,
            "sandbox_required": sandbox_required,
            "version": version,
            "category": category,
        })

    logger.info("routes.tools.list", count=len(result))
    return result
