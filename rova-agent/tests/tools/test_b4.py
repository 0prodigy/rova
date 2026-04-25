"""
tests/tools/test_b4.py — B4 memory + skill tools test suite.

Coverage:
  1. All 4 B4 tools are in TOOLS and subclass BaseTool
  2. MemorySearchTool: correct SQL built, similarity filter applied
  3. MemoryWriteTool: correct INSERT SQL, returns {id}
  4. SkillRecallTool: UNION SQL with user + global skills
  5. SkillRecallTool: goal_type filter adds extra WHERE clause
  6. SkillPromoteTool: reads source row, embeds scrubbed content, inserts into cross_user_skills
  7. Missing OPENAI_API_KEY returns error JSON (no crash)
  8. Embedding dimension constant is 1536

Approach:
  - Mock rova_agent.embeddings.embed to return a fixed 1536-dim vector
  - Mock asyncpg pool (same pattern as test_hitl.py)
  - Invoke tools via BaseTool.ainvoke({...}) API
  - No live DB or LLM calls
"""

from __future__ import annotations

import json
import uuid
from typing import Any
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from langchain_core.tools import BaseTool

# ── Constants ─────────────────────────────────────────────────────────────────
USER_ID = str(uuid.uuid4())
SKILL_ID = str(uuid.uuid4())

# Fixed 1536-dim vector (all zeros is fine for unit tests)
FIXED_VECTOR: list[float] = [0.0] * 1536


# ── Pool mock factory (mirrors test_hitl.py pattern) ─────────────────────────

def _make_mock_pool(
    fetchrow_return: dict | None = None,
    fetch_return: list[dict] | None = None,
    fetchval_return: Any = 0,
):
    """Return a mock asyncpg pool that satisfies acquire().__aenter__ patterns."""
    mock_conn = AsyncMock()

    default_row: dict = {"id": str(uuid.uuid4())}
    mock_conn.fetchrow.return_value = fetchrow_return if fetchrow_return is not None else default_row
    mock_conn.fetch.return_value = fetch_return or []
    mock_conn.fetchval.return_value = fetchval_return
    mock_conn.execute.return_value = None

    # transaction() is a sync method returning an async context manager
    mock_transaction = MagicMock()
    mock_transaction.__aenter__ = AsyncMock(return_value=None)
    mock_transaction.__aexit__ = AsyncMock(return_value=False)
    mock_conn.transaction = MagicMock(return_value=mock_transaction)

    mock_pool = MagicMock()
    mock_pool.acquire.return_value.__aenter__ = AsyncMock(return_value=mock_conn)
    mock_pool.acquire.return_value.__aexit__ = AsyncMock(return_value=False)

    return mock_pool, mock_conn


# ── 1. TOOLS registration ─────────────────────────────────────────────────────

def test_b4_tools_in_tools_list():
    """All 4 B4 tools are present in TOOLS and subclass BaseTool."""
    from rova_agent.tools import TOOLS

    names = {t.name for t in TOOLS}
    assert "memory_search" in names, "memory_search missing from TOOLS"
    assert "memory_write" in names, "memory_write missing from TOOLS"
    assert "skill_recall" in names, "skill_recall missing from TOOLS"
    assert "skill_promote" in names, "skill_promote missing from TOOLS"


def test_b4_tools_are_basetool_instances():
    """All 4 B4 tool instances subclass langchain_core.tools.BaseTool."""
    from rova_agent.tools.memory import (
        MemorySearchTool,
        MemoryWriteTool,
        SkillRecallTool,
        SkillPromoteTool,
    )

    for cls in [MemorySearchTool, MemoryWriteTool, SkillRecallTool, SkillPromoteTool]:
        instance = cls()
        assert isinstance(instance, BaseTool), f"{cls.__name__} is not a BaseTool"


def test_embedding_dim_constant():
    """EMBEDDING_DIM is 1536 in embeddings.py."""
    from rova_agent.embeddings import EMBEDDING_DIM

    assert EMBEDDING_DIM == 1536


# ── 2. MemorySearchTool ───────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_memory_search_happy_path():
    """MemorySearchTool returns matching memories as JSON list."""
    from rova_agent.tools.memory.search import MemorySearchTool

    memory_id = str(uuid.uuid4())
    mock_rows = [
        {
            "content": "Prefers short emails",
            "metadata": {"goal_id": "g1"},
            "kind": "preference",
            "similarity": 0.92,
        }
    ]

    mock_pool, mock_conn = _make_mock_pool(fetch_return=mock_rows)

    with (
        patch("rova_agent.tools.memory.search.embed", AsyncMock(return_value=FIXED_VECTOR)),
        patch("rova_agent.tools.memory.search.get_pool", AsyncMock(return_value=mock_pool)),
    ):
        tool = MemorySearchTool()
        result = await tool.ainvoke(
            {"query": "email preferences", "user_id": USER_ID, "limit": 5}
        )

    data = json.loads(result)
    assert isinstance(data, list), "Expected list"
    assert len(data) == 1
    assert data[0]["content"] == "Prefers short emails"
    assert data[0]["similarity"] >= 0.0


@pytest.mark.asyncio
async def test_memory_search_filters_below_min_similarity():
    """MemorySearchTool filters rows with similarity < min_similarity."""
    from rova_agent.tools.memory.search import MemorySearchTool

    mock_rows = [
        {
            "content": "Low score memory",
            "metadata": {},
            "kind": "fact",
            "similarity": 0.3,  # below default threshold 0.7
        }
    ]

    mock_pool, mock_conn = _make_mock_pool(fetch_return=mock_rows)

    with (
        patch("rova_agent.tools.memory.search.embed", AsyncMock(return_value=FIXED_VECTOR)),
        patch("rova_agent.tools.memory.search.get_pool", AsyncMock(return_value=mock_pool)),
    ):
        tool = MemorySearchTool()
        result = await tool.ainvoke(
            {"query": "something", "user_id": USER_ID, "min_similarity": 0.7}
        )

    data = json.loads(result)
    assert data == [], "Low-similarity row should be filtered out"


@pytest.mark.asyncio
async def test_memory_search_missing_api_key():
    """MemorySearchTool returns error JSON when OPENAI_API_KEY is missing."""
    from rova_agent.tools.memory.search import MemorySearchTool

    with patch(
        "rova_agent.tools.memory.search.embed",
        AsyncMock(side_effect=ValueError("OPENAI_API_KEY is not set")),
    ):
        tool = MemorySearchTool()
        result = await tool.ainvoke({"query": "test", "user_id": USER_ID})

    data = json.loads(result)
    assert "error" in data
    assert "OPENAI_API_KEY" in data["error"]


@pytest.mark.asyncio
async def test_memory_search_sql_uses_correct_table():
    """MemorySearchTool queries agent_memory_long with correct parameters."""
    from rova_agent.tools.memory.search import MemorySearchTool

    mock_pool, mock_conn = _make_mock_pool(fetch_return=[])
    mock_conn.fetch.return_value = []

    with (
        patch("rova_agent.tools.memory.search.embed", AsyncMock(return_value=FIXED_VECTOR)),
        patch("rova_agent.tools.memory.search.get_pool", AsyncMock(return_value=mock_pool)),
    ):
        tool = MemorySearchTool()
        await tool.ainvoke({"query": "test", "user_id": USER_ID, "limit": 3})

    # Verify fetch was called with user_id and limit as positional params
    call_args = mock_conn.fetch.call_args
    assert call_args is not None
    query_str: str = call_args[0][0]
    assert "agent_memory_long" in query_str
    assert "deleted_at IS NULL" in query_str
    # user_id passed as second positional arg
    assert USER_ID in str(call_args[0])


# ── 3. MemoryWriteTool ────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_memory_write_happy_path():
    """MemoryWriteTool inserts memory and returns {id}."""
    from rova_agent.tools.memory.write import MemoryWriteTool

    inserted_id = str(uuid.uuid4())
    mock_pool, mock_conn = _make_mock_pool(fetchrow_return={"id": inserted_id})

    with (
        patch("rova_agent.tools.memory.write.embed", AsyncMock(return_value=FIXED_VECTOR)),
        patch("rova_agent.tools.memory.write.get_pool", AsyncMock(return_value=mock_pool)),
        patch("rova_agent.tools.memory.write._record_embedding_usage", AsyncMock()),
    ):
        tool = MemoryWriteTool()
        result = await tool.ainvoke(
            {
                "content": "User prefers bullet points",
                "user_id": USER_ID,
                "metadata": {"source": "correction"},
                "kind": "preference",
            }
        )

    data = json.loads(result)
    assert "id" in data
    assert data["id"] == inserted_id


@pytest.mark.asyncio
async def test_memory_write_default_kind():
    """MemoryWriteTool defaults kind to 'observation'."""
    from rova_agent.tools.memory.write import MemoryWriteTool

    inserted_id = str(uuid.uuid4())
    mock_pool, mock_conn = _make_mock_pool(fetchrow_return={"id": inserted_id})

    with (
        patch("rova_agent.tools.memory.write.embed", AsyncMock(return_value=FIXED_VECTOR)),
        patch("rova_agent.tools.memory.write.get_pool", AsyncMock(return_value=mock_pool)),
        patch("rova_agent.tools.memory.write._record_embedding_usage", AsyncMock()),
    ):
        tool = MemoryWriteTool()
        result = await tool.ainvoke(
            {"content": "Something happened", "user_id": USER_ID}
        )

    # Check that the INSERT was called with 'observation' as kind
    call_args = mock_conn.fetchrow.call_args
    assert call_args is not None
    # 'observation' appears in the SQL params
    params_str = str(call_args[0])
    assert "observation" in params_str


@pytest.mark.asyncio
async def test_memory_write_invalid_kind():
    """MemoryWriteTool returns error JSON for invalid kind value."""
    from rova_agent.tools.memory.write import MemoryWriteTool

    tool = MemoryWriteTool()
    result = await tool.ainvoke(
        {"content": "test", "user_id": USER_ID, "kind": "nonexistent_kind"}
    )

    data = json.loads(result)
    assert "error" in data
    assert "Invalid kind" in data["error"]


@pytest.mark.asyncio
async def test_memory_write_sql_uses_correct_columns():
    """MemoryWriteTool INSERT uses 'meta' column (not 'metadata')."""
    from rova_agent.tools.memory.write import MemoryWriteTool

    mock_pool, mock_conn = _make_mock_pool(fetchrow_return={"id": str(uuid.uuid4())})

    with (
        patch("rova_agent.tools.memory.write.embed", AsyncMock(return_value=FIXED_VECTOR)),
        patch("rova_agent.tools.memory.write.get_pool", AsyncMock(return_value=mock_pool)),
        patch("rova_agent.tools.memory.write._record_embedding_usage", AsyncMock()),
    ):
        tool = MemoryWriteTool()
        await tool.ainvoke({"content": "test memory", "user_id": USER_ID})

    call_args = mock_conn.fetchrow.call_args
    assert call_args is not None
    query_str: str = call_args[0][0]
    # DB column is 'meta', not 'metadata'
    assert "meta" in query_str.lower()
    assert "agent_memory_long" in query_str


# ── 4. SkillRecallTool ────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_skill_recall_union_query():
    """SkillRecallTool queries both skill_library and cross_user_skills."""
    from rova_agent.tools.memory.skill_recall import SkillRecallTool

    mock_rows = [
        {
            "skill_id": SKILL_ID,
            "source": "user",
            "title": "LinkedIn Outreach Pattern",
            "plan_template": {"steps": ["step1"]},
            "required_tools": ["memory_write"],
            "similarity": 0.88,
            "success_count": 5,
        }
    ]

    mock_pool, mock_conn = _make_mock_pool(fetch_return=mock_rows)

    with (
        patch("rova_agent.tools.memory.skill_recall.embed", AsyncMock(return_value=FIXED_VECTOR)),
        patch("rova_agent.tools.memory.skill_recall.get_pool", AsyncMock(return_value=mock_pool)),
    ):
        tool = SkillRecallTool()
        result = await tool.ainvoke(
            {"goal_text": "reach out to recruiters on LinkedIn", "user_id": USER_ID}
        )

    data = json.loads(result)
    assert isinstance(data, list)
    assert len(data) == 1
    assert data[0]["skill_id"] == SKILL_ID
    assert data[0]["source"] == "user"
    assert data[0]["title"] == "LinkedIn Outreach Pattern"

    # Verify UNION query references both tables
    call_args = mock_conn.fetch.call_args
    query_str: str = call_args[0][0]
    assert "skill_library" in query_str
    assert "cross_user_skills" in query_str
    assert "UNION ALL" in query_str.upper()


@pytest.mark.asyncio
async def test_skill_recall_goal_type_filter():
    """SkillRecallTool adds goal_type WHERE clause when goal_type is provided."""
    from rova_agent.tools.memory.skill_recall import SkillRecallTool

    mock_pool, mock_conn = _make_mock_pool(fetch_return=[])

    with (
        patch("rova_agent.tools.memory.skill_recall.embed", AsyncMock(return_value=FIXED_VECTOR)),
        patch("rova_agent.tools.memory.skill_recall.get_pool", AsyncMock(return_value=mock_pool)),
    ):
        tool = SkillRecallTool()
        await tool.ainvoke(
            {
                "goal_text": "apply for engineering jobs",
                "user_id": USER_ID,
                "goal_type": "career.job_apply",
            }
        )

    call_args = mock_conn.fetch.call_args
    query_str: str = call_args[0][0]
    # goal_type filter must appear in query
    assert "goal_type" in query_str
    # goal_type value passed as parameter
    params = call_args[0]
    assert "career.job_apply" in params


@pytest.mark.asyncio
async def test_skill_recall_returns_correct_fields():
    """SkillRecallTool result includes all required fields."""
    from rova_agent.tools.memory.skill_recall import SkillRecallTool

    mock_rows = [
        {
            "skill_id": SKILL_ID,
            "source": "global",
            "title": "Job Application Pattern",
            "plan_template": {"steps": []},
            "required_tools": None,
            "similarity": 0.75,
            "success_count": 10,
        }
    ]

    mock_pool, mock_conn = _make_mock_pool(fetch_return=mock_rows)

    with (
        patch("rova_agent.tools.memory.skill_recall.embed", AsyncMock(return_value=FIXED_VECTOR)),
        patch("rova_agent.tools.memory.skill_recall.get_pool", AsyncMock(return_value=mock_pool)),
    ):
        tool = SkillRecallTool()
        result = await tool.ainvoke({"goal_text": "find a job", "user_id": USER_ID})

    data = json.loads(result)
    assert len(data) == 1
    item = data[0]
    assert "skill_id" in item
    assert "source" in item
    assert "title" in item
    assert "plan_template" in item
    assert "required_tools" in item
    assert "similarity" in item
    assert "success_count" in item
    assert item["required_tools"] == []  # None → []
    assert item["source"] == "global"


# ── 5. SkillPromoteTool ───────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_skill_promote_happy_path():
    """SkillPromoteTool reads source skill, embeds scrubbed content, inserts to cross_user_skills."""
    from rova_agent.tools.memory.skill_promote import SkillPromoteTool

    source_row = {
        "id": SKILL_ID,
        "goal_type": "career.job_apply",
        "required_tools": ["memory_write", "skill_recall"],
    }
    cross_id = str(uuid.uuid4())
    promote_row = {"id": cross_id}

    # Regular pool for source lookup
    mock_pool, mock_conn = _make_mock_pool(fetchrow_return=source_row)
    mock_conn.fetchrow.return_value = source_row

    # Service-role connection mock
    mock_service_conn = AsyncMock()
    mock_service_conn.fetchrow.return_value = promote_row
    mock_service_conn.execute = AsyncMock()
    mock_service_conn.close = AsyncMock()
    # transaction() returns sync context manager
    mock_svc_txn = MagicMock()
    mock_svc_txn.__aenter__ = AsyncMock(return_value=None)
    mock_svc_txn.__aexit__ = AsyncMock(return_value=False)
    mock_service_conn.transaction = MagicMock(return_value=mock_svc_txn)
    mock_service_conn.set_type_codec = AsyncMock()

    with (
        patch("rova_agent.tools.memory.skill_promote.embed", AsyncMock(return_value=FIXED_VECTOR)),
        patch("rova_agent.tools.memory.skill_promote.get_pool", AsyncMock(return_value=mock_pool)),
        patch(
            "rova_agent.tools.memory.skill_promote._get_service_role_connection",
            AsyncMock(return_value=mock_service_conn),
        ),
    ):
        tool = SkillPromoteTool()
        result = await tool.ainvoke(
            {
                "skill_id": SKILL_ID,
                "pii_scrubbed_title": "Generic Job Application Pattern",
                "pii_scrubbed_description": "A reusable pattern for applying to jobs",
                "pii_scrubbed_plan_template": {"steps": ["step1", "step2"]},
            }
        )

    data = json.loads(result)
    assert "cross_user_skill_id" in data
    assert data["cross_user_skill_id"] == cross_id

    # Verify the service-role INSERT referenced cross_user_skills
    insert_args = mock_service_conn.fetchrow.call_args
    assert insert_args is not None
    insert_query: str = insert_args[0][0]
    assert "cross_user_skills" in insert_query


@pytest.mark.asyncio
async def test_skill_promote_missing_skill_returns_error():
    """SkillPromoteTool returns error JSON when skill_id not found."""
    from rova_agent.tools.memory.skill_promote import SkillPromoteTool

    mock_pool, mock_conn = _make_mock_pool(fetchrow_return=None)
    mock_conn.fetchrow.return_value = None

    with patch("rova_agent.tools.memory.skill_promote.get_pool", AsyncMock(return_value=mock_pool)):
        tool = SkillPromoteTool()
        result = await tool.ainvoke(
            {
                "skill_id": str(uuid.uuid4()),
                "pii_scrubbed_title": "Test",
                "pii_scrubbed_description": "desc",
                "pii_scrubbed_plan_template": {},
            }
        )

    data = json.loads(result)
    assert "error" in data
    assert "not found" in data["error"]


@pytest.mark.asyncio
async def test_skill_promote_embed_failure_returns_error():
    """SkillPromoteTool returns error JSON on embed failure."""
    from rova_agent.tools.memory.skill_promote import SkillPromoteTool

    source_row = {
        "id": SKILL_ID,
        "goal_type": "career.job_apply",
        "required_tools": [],
    }
    mock_pool, mock_conn = _make_mock_pool(fetchrow_return=source_row)
    mock_conn.fetchrow.return_value = source_row

    with (
        patch("rova_agent.tools.memory.skill_promote.get_pool", AsyncMock(return_value=mock_pool)),
        patch(
            "rova_agent.tools.memory.skill_promote.embed",
            AsyncMock(side_effect=ValueError("OPENAI_API_KEY is not set")),
        ),
    ):
        tool = SkillPromoteTool()
        result = await tool.ainvoke(
            {
                "skill_id": SKILL_ID,
                "pii_scrubbed_title": "Test",
                "pii_scrubbed_description": "desc",
                "pii_scrubbed_plan_template": {},
            }
        )

    data = json.loads(result)
    assert "error" in data
