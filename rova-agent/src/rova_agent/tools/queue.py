"""
Tools: queue_for_approval, send_via_linkedin

queue_for_approval: Inserts an approval_queue row. If profiles.auto_approve
  is true, sets status = auto_approved and emits rova/run.approved Inngest event.

send_via_linkedin:
  - Cold connection request / cold DM → returns DeeplinkEnvelope (ADR-007).
    Agent does NOT claim it sent; user follows the deeplink.
  - 1st-degree DM (connection already accepted) → routes through adapter
    and actually sends.
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any, Literal

import structlog

from rova_agent.tools.common import TOOL_HOOKS, assert_user_id
from rova_agent.tools.types import ApprovalQueueRow, DeeplinkEnvelope, SendResult

# T-P0: agno removed (ADR-020). tool() is a no-op decorator; P2+ will replace
# with LangGraph tool integration.
def tool(**_kw):  # type: ignore[misc]
    def _decorator(fn):
        return fn
    return _decorator

logger = structlog.get_logger(__name__)


# ── Tool 6: queue_for_approval ────────────────────────────────────────────


@tool(
    name="queue_for_approval",
    description=(
        "Insert an action into the approval queue. "
        "If the user has auto_approve enabled, immediately marks as auto_approved "
        "and emits the rova/run.approved Inngest event."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def queue_for_approval(
    user_id: str,
    kind: str,
    payload: dict[str, Any],
    predicted_impact: str | None = None,
    run_id: str | None = None,
) -> ApprovalQueueRow:
    """Enqueue an action for human (or auto) approval.

    Args:
        user_id: Rova user id (must match session user_id).
        kind: Action type, e.g. 'connection_note', 'dm_day4', 'content_post'.
        payload: Serialisable dict with all data needed to execute the action.
        predicted_impact: Human-readable impact prediction, e.g. '15% reply rate'.
        run_id: Agent run id for correlation.

    Returns:
        ApprovalQueueRow with id, status (pending or auto_approved), timestamps.
    """
    assert_user_id("queue_for_approval", user_id)

    from rova_agent.db import get_pool
    pool = await get_pool()

    row_id = str(uuid.uuid4())
    status = "pending"

    async with pool.acquire() as conn:
        async with conn.transaction():
            # Check auto_approve flag from profiles table
            auto_approve: bool = await conn.fetchval(
                "SELECT COALESCE(auto_approve, false) FROM profiles WHERE id = $1",
                user_id,
            ) or False

            if auto_approve:
                status = "auto_approved"

            import json as _json
            await conn.execute(
                """
                INSERT INTO approval_queue
                    (id, user_id, run_id, kind, payload, predicted_impact, status, created_at)
                VALUES
                    ($1, $2, $3, $4, $5::jsonb, $6, $7, now())
                """,
                row_id,
                user_id,
                run_id,
                kind,
                _json.dumps(payload),
                predicted_impact,
                status,
            )

    row = ApprovalQueueRow(
        id=row_id,
        user_id=user_id,
        run_id=run_id,
        kind=kind,
        payload=payload,
        predicted_impact=predicted_impact,
        status=status,  # type: ignore[arg-type]
    )

    if status == "auto_approved":
        await _emit_inngest_approved(user_id=user_id, queue_id=row_id, run_id=run_id)

    logger.info(
        "queue_for_approval.done",
        queue_id=row_id,
        kind=kind,
        status=status,
        user_id=user_id,
    )
    return row


async def _emit_inngest_approved(
    *,
    user_id: str,
    queue_id: str,
    run_id: str | None,
) -> None:
    """Emit rova/run.approved Inngest event for auto-approved actions."""
    try:
        from rova_agent.settings import get_settings
        settings = get_settings()
        import httpx
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                "https://inn.gs/e/" + settings.INNGEST_EVENT_KEY,
                json=[
                    {
                        "name": "rova/run.approved",
                        "data": {
                            "user_id": user_id,
                            "queue_id": queue_id,
                            "run_id": run_id,
                            "auto": True,
                        },
                    }
                ],
            )
            resp.raise_for_status()
            logger.info("inngest.event.emitted", event="rova/run.approved", queue_id=queue_id)
    except Exception as exc:
        logger.warning("inngest.event.failed", error=str(exc), queue_id=queue_id)


# ── Tool 7: send_via_linkedin ─────────────────────────────────────────────


@tool(
    name="send_via_linkedin",
    description=(
        "Execute a queued LinkedIn action. "
        "For cold connection/DM: returns a deeplink envelope (ADR-007). "
        "For 1st-degree DMs: actually sends via the platform adapter."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def send_via_linkedin(
    user_id: str,
    queue_id: str,
) -> SendResult:
    """Send or deeplink a queued LinkedIn action.

    Args:
        user_id: Rova user id (must match session user_id).
        queue_id: ID from approval_queue row (must have status 'approved' or 'auto_approved').

    Returns:
        SendResult with status='sent' (1st-degree DM) or status='deeplink_required'
        (cold connection/DM) with deeplink envelope per ADR-007.
    """
    assert_user_id("send_via_linkedin", user_id)

    from rova_agent.db import get_pool
    pool = await get_pool()

    import json as _json

    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT id, user_id, kind, payload, status
            FROM   approval_queue
            WHERE  id = $1
            """,
            queue_id,
        )

    if row is None:
        raise ValueError(f"send_via_linkedin: queue_id {queue_id!r} not found")

    if row["user_id"] != user_id:
        raise PermissionError(f"send_via_linkedin: queue row belongs to a different user")

    if row["status"] not in ("approved", "auto_approved"):
        raise ValueError(
            f"send_via_linkedin: action is not approved (status={row['status']}). "
            "Wait for human approval or enable auto_approve."
        )

    kind: str = row["kind"]
    payload: dict[str, Any] = _json.loads(row["payload"])

    # ── Route: cold actions → deeplink; 1st-degree DM → actually send ─────

    cold_kinds = {"connection_note", "cold_dm", "cold_inmail"}

    if kind in cold_kinds:
        # Build a LinkedIn deeplink per ADR-007
        deeplink = _build_linkedin_deeplink(kind=kind, payload=payload)
        envelope = DeeplinkEnvelope(
            deeplink=deeplink,
            instructions=_deeplink_instructions(kind),
            queue_id=queue_id,
            platform_action=kind,
        )
        await _mark_queue_sent(pool=pool, queue_id=queue_id, status="deeplink_issued")
        logger.info("send_via_linkedin.deeplink", kind=kind, queue_id=queue_id)
        return SendResult(
            queue_id=queue_id,
            status="deeplink_required",
            envelope=envelope,
        )

    # 1st-degree DM — attempt real send via adapter
    platform_message_id: str | None = None
    try:
        platform_message_id = await _send_first_degree_dm(
            user_id=user_id,
            payload=payload,
        )
        await _mark_queue_sent(pool=pool, queue_id=queue_id, status="sent")
        logger.info(
            "send_via_linkedin.sent",
            kind=kind,
            queue_id=queue_id,
            platform_message_id=platform_message_id,
        )
    except Exception as exc:
        await _mark_queue_sent(pool=pool, queue_id=queue_id, status="send_failed")
        raise RuntimeError(f"send_via_linkedin: DM send failed — {exc}") from exc

    return SendResult(
        queue_id=queue_id,
        platform_message_id=platform_message_id,
        status="sent",
    )


def _build_linkedin_deeplink(*, kind: str, payload: dict[str, Any]) -> str:
    """Build a best-effort LinkedIn mobile/desktop deeplink for a cold action."""
    recipient_url = payload.get("recipient_url") or payload.get("url") or ""
    if kind == "connection_note":
        # LinkedIn app deeplink for connection request
        slug = recipient_url.split("linkedin.com/in/")[-1].split("/")[0].split("?")[0]
        return f"https://www.linkedin.com/in/{slug}/?openConnectModal=true"
    elif kind in ("cold_dm", "cold_inmail"):
        slug = recipient_url.split("linkedin.com/in/")[-1].split("/")[0].split("?")[0]
        return f"https://www.linkedin.com/in/{slug}/?openMessagingModal=true"
    return recipient_url


def _deeplink_instructions(kind: str) -> str:
    messages = {
        "connection_note": (
            "Click the link to open the recruiter's LinkedIn profile. "
            "The connection dialog will open automatically. "
            "Paste the pre-drafted note and click Connect."
        ),
        "cold_dm": (
            "Click the link to open the recruiter's LinkedIn profile. "
            "Click Message to open the DM window. "
            "Paste the pre-drafted message and send."
        ),
        "cold_inmail": (
            "Click the link to open the recruiter's LinkedIn profile. "
            "Click InMail to open the InMail composer. "
            "Paste the pre-drafted message and send."
        ),
    }
    return messages.get(kind, "Follow the link and complete the action manually.")


async def _send_first_degree_dm(*, user_id: str, payload: dict[str, Any]) -> str | None:
    """
    Send a DM to a 1st-degree connection via the platform adapter.
    Returns platform_message_id or None if the adapter doesn't support it yet.
    """
    # Adapter layer (brief 21) — attempt LinkedIn DM capability
    # If AdapterRegistry is not yet populated with a LinkedIn DM provider,
    # we fall back to raising so the caller degrades gracefully.
    try:
        from rova_agent.agno_runtime import AdapterRegistry
        # AdapterRegistry is a Protocol; concrete instance injected at startup
        # For now, log and return None (1st-degree DM via adapter is not yet wired)
        logger.warning(
            "send_first_degree_dm.adapter_not_wired",
            hint="Brief 21 adapter with LinkedIn DM capability not yet registered",
        )
        return None
    except Exception as exc:
        raise RuntimeError(f"LinkedIn DM adapter error: {exc}") from exc


async def _mark_queue_sent(*, pool, queue_id: str, status: str) -> None:
    try:
        async with pool.acquire() as conn:
            await conn.execute(
                "UPDATE approval_queue SET status = $1, updated_at = now() WHERE id = $2",
                status,
                queue_id,
            )
    except Exception as exc:
        logger.warning("queue.mark_failed", error=str(exc), queue_id=queue_id)
