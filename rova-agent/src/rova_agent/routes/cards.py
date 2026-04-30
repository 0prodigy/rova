"""
Cards API — Wave C6 wiring of approval_queue rows where action_type='copy_paste_card'.

Routes:
  GET  /api/goals/{run_id}/cards            → {cards: [...], pending_count: int}
  POST /api/goals/{run_id}/cards/{card_id}/confirm
       body: {action: "i_did_it"|"skip"|"reject"}
       returns: {ok: true, status: "confirmed"}

These routes are server-side only and trust the caller. The Next.js mirror in
app/src/app/api/goals/[id]/cards/* layers Supabase auth on top.
"""
from __future__ import annotations

from datetime import datetime
from typing import Literal

import structlog
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from rova_agent.db import get_pool

logger = structlog.get_logger(__name__)

router = APIRouter(prefix="/api/goals", tags=["cards"])


class CardOut(BaseModel):
    card_id: str
    title: str | None
    body: str
    destination_url: str | None
    instructions: str | None
    confirm_action: str | None
    status: str
    created_at: datetime


class CardsResponse(BaseModel):
    cards: list[CardOut]
    pending_count: int


class ConfirmRequest(BaseModel):
    action: Literal["i_did_it", "skip", "reject"]


class ConfirmResponse(BaseModel):
    ok: bool
    status: str


@router.get("/{run_id}/cards", response_model=CardsResponse)
async def list_cards(run_id: str) -> CardsResponse:
    pool = await get_pool()
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            SELECT id, card_title, draft_content, destination_url_card,
                   instructions_card, confirm_action_card, status, created_at
            FROM approval_queue
            WHERE run_id = $1::uuid AND action_type = 'copy_paste_card'
            ORDER BY created_at DESC
            LIMIT 200
            """,
            run_id,
        )
    cards = [
        CardOut(
            card_id=str(r["id"]),
            title=r["card_title"],
            body=r["draft_content"],
            destination_url=r["destination_url_card"],
            instructions=r["instructions_card"],
            confirm_action=r["confirm_action_card"],
            status=r["status"],
            created_at=r["created_at"],
        )
        for r in rows
    ]
    pending = sum(1 for c in cards if c.status == "pending")
    return CardsResponse(cards=cards, pending_count=pending)


@router.post("/{run_id}/cards/{card_id}/confirm", response_model=ConfirmResponse)
async def confirm_card(run_id: str, card_id: str, body: ConfirmRequest) -> ConfirmResponse:
    new_status = {
        "i_did_it": "approved",
        "skip": "expired",
        "reject": "rejected",
    }[body.action]

    pool = await get_pool()
    async with pool.acquire() as conn:
        result = await conn.execute(
            """
            UPDATE approval_queue
            SET status = $1::approval_status,
                confirm_action_card = $2,
                reviewed_at = now()
            WHERE id = $3::uuid AND run_id = $4::uuid AND action_type = 'copy_paste_card'
            """,
            new_status, body.action, card_id, run_id,
        )
    if result.endswith(" 0"):
        raise HTTPException(status_code=404, detail="card not found")

    # Resume LangGraph thread (best-effort, non-blocking)
    try:
        await _resume_thread(run_id=run_id, card_id=card_id, action=body.action)
    except Exception as e:
        logger.warning("cards.resume_failed", error=str(e), run_id=run_id, card_id=card_id)

    return ConfirmResponse(ok=True, status=new_status)


async def _resume_thread(*, run_id: str, card_id: str, action: str) -> None:
    """Best-effort: emit Inngest event so the runtime resumes the LangGraph
    thread keyed by run_id. Implementation hooks into Wave E1 once the
    runtime exposes the resume entrypoint."""
    try:
        import inngest
        from rova_agent.inngest_client import get_client
        client = get_client()
        await client.send(inngest.Event(
            name="rova/run.card_confirmed",
            data={"run_id": run_id, "card_id": card_id, "action": action},
        ))
    except Exception as exc:
        logger.warning("cards.inngest_emit_failed", error=str(exc))
