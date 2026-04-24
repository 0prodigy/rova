"""
Memory layer Pydantic types.

All memory ops go through these types; DB columns map 1-to-1 with migration 007.

OSS inspiration: agno-agi/agno cookbook/11_memory/ user memory patterns;
langchain-ai/social-media-agent memory reflection prompt structure.
"""

from __future__ import annotations

from datetime import datetime
from enum import Enum
from typing import Any
from uuid import UUID

from pydantic import BaseModel, Field


class MemoryKind(str, Enum):
    """Mirrors the `memory_kind` enum in migration 007_agent_memory.sql."""

    brand_voice = "brand_voice"
    correction = "correction"
    lesson = "lesson"
    outcome = "outcome"
    preference = "preference"
    fact = "fact"


class MemoryItem(BaseModel):
    """
    Loaded memory item (read path).

    `score` is present when returned from similarity_search; None for direct reads.
    """

    id: UUID
    user_id: UUID
    kind: MemoryKind
    content: str
    meta: dict[str, Any] = Field(default_factory=dict)
    source_run_id: UUID | None = None
    score: float | None = None  # cosine similarity when from search
    deleted_at: datetime | None = None
    created_at: datetime
    updated_at: datetime


class MemoryWrite(BaseModel):
    """
    Write request for a new long-term memory fragment.

    `embedding` is computed by embed.py before the DB write; callers don't supply it.
    """

    user_id: UUID
    kind: MemoryKind
    content: str
    meta: dict[str, Any] = Field(default_factory=dict)
    source_run_id: UUID | None = None


class Correction(BaseModel):
    """
    A user correction event (user edited or rejected an agent draft).

    Written by correction.py → kind=correction fragment with back-reference.
    """

    approval_id: UUID
    user_id: UUID
    run_id: UUID | None = None
    original_text: str
    corrected_text: str
    correction_kind: str  # e.g. "edit", "reject_with_note"
    note: str | None = None


class OutcomeIndexedLearning(BaseModel):
    """
    Structured learning from a completed run.

    learn.py extracts these from agent_observations and writes them
    as kind=lesson / kind=outcome / kind=correction fragments.
    """

    run_id: UUID
    user_id: UUID
    lessons: list[str] = Field(default_factory=list)          # kind=lesson
    outcome_deltas: list[str] = Field(default_factory=list)   # kind=outcome
    correction_refs: list[UUID] = Field(default_factory=list) # kind=correction (back-refs)
