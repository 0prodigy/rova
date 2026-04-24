"""
POST /corrections — Receive a user correction from the Next.js approval queue.

Called by app/src/app/api/corrections/route.ts via a signed internal request.
Auth: HMAC middleware (HMACAuthMiddleware) verifies the request is from Next.js.

The user_id is extracted from the request body (sent by Next.js from the
authenticated Supabase session — NOT trusted from an anonymous caller).
The HMAC token ensures only our own Next.js service can call this endpoint.

Correction is written as an append-only kind=correction fragment in
agent_memory_long. The approval_queue item itself is updated in the DB
by Next.js before calling this endpoint.
"""

from __future__ import annotations

from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field

import structlog

from rova_agent.memory.correction import ingest_correction

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/corrections", tags=["corrections"])


class CorrectionRequest(BaseModel):
    """
    Correction ingest payload from Next.js.

    user_id is forwarded from the authenticated Supabase session.
    approval_id is the approval_queue row being corrected.
    """

    user_id: UUID = Field(..., description="Authenticated Rova user UUID (from Supabase session)")
    approval_id: UUID = Field(..., description="approval_queue row UUID")
    original_text: str = Field(..., description="Agent's original draft")
    corrected_text: str = Field(..., description="User's corrected version (same as original if rejection)")
    correction_kind: Literal["edit", "reject_with_note", "reject"] = Field(
        ...,
        description="Type of correction: edit (user changed text), reject_with_note, or plain reject",
    )
    note: str | None = Field(default=None, description="Optional rejection note")
    run_id: UUID | None = Field(default=None, description="Agent run that produced the draft (if known)")


class CorrectionResponse(BaseModel):
    fragment_id: str
    status: str = "written"


@router.post("", response_model=CorrectionResponse, status_code=status.HTTP_201_CREATED)
async def post_correction(request: Request, body: CorrectionRequest) -> CorrectionResponse:
    """
    Ingest a user correction and write it as an append-only memory fragment.

    Called by Next.js when the user edits or rejects an approval queue item.
    HMAC middleware ensures this endpoint is only reachable from our own backend.
    """
    pool = getattr(request.app.state, "pool", None)
    if pool is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="DB pool not initialised — service starting up",
        )

    try:
        fragment_id = await ingest_correction(
            user_id=body.user_id,
            approval_id=body.approval_id,
            original_text=body.original_text,
            corrected_text=body.corrected_text,
            correction_kind=body.correction_kind,
            note=body.note,
            run_id=body.run_id,
            pool=pool,
        )
    except Exception as exc:
        logger.error(
            "corrections.route.failed",
            user_id=str(body.user_id),
            approval_id=str(body.approval_id),
            error=str(exc),
        )
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Failed to ingest correction",
        ) from exc

    return CorrectionResponse(fragment_id=str(fragment_id))
