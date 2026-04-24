"""
Correction ingest API.

Called when a user edits or rejects a draft in the approval queue.
Writes an append-only kind=correction memory fragment with back-reference
to the approval_queue item.

Called from:
  - rova-agent/src/rova_agent/routes/corrections.py (FastAPI endpoint)
  - Which is called by app/src/app/api/corrections/route.ts (Next.js)

GDPR / isolation:
  - user_id is always taken from the authenticated session, never from the
    request body. The route handler is responsible for this.
  - Corrections are append-only. An edit creates a NEW fragment; it does not
    overwrite any prior fragment.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

import structlog
from opentelemetry import trace as otel_trace

from rova_agent.memory.schema import MemoryKind, MemoryWrite
from rova_agent.memory import store

logger = structlog.get_logger(__name__)


async def ingest_correction(
    *,
    user_id: UUID,
    approval_id: UUID,
    original_text: str,
    corrected_text: str,
    correction_kind: str,
    note: str | None = None,
    run_id: UUID | None = None,
    pool: Any,
) -> UUID:
    """
    Persist a user correction as an append-only memory fragment.

    Args:
        user_id:         Authenticated Rova user UUID (NEVER from request body).
        approval_id:     The approval_queue item being corrected.
        original_text:   The agent's original output.
        corrected_text:  What the user changed it to (same as original for rejections).
        correction_kind: "edit" | "reject_with_note" | "reject"
        note:            Optional rejection note.
        run_id:          The run that generated the original draft (if known).
        pool:            asyncpg Pool.

    Returns:
        UUID of the new memory fragment.
    """
    tracer = _tracer()
    with tracer.start_as_current_span("rova.memory.ingest_correction") as span:
        span.set_attribute("rova.user_id", str(user_id))
        span.set_attribute("memory.approval_id", str(approval_id))
        span.set_attribute("memory.correction_kind", correction_kind)

        # Build a human-readable correction content string
        if correction_kind == "edit":
            content = (
                f"User corrected agent draft (approval {approval_id}).\n"
                f"Original: {original_text}\n"
                f"Corrected to: {corrected_text}"
            )
        elif correction_kind in ("reject_with_note",):
            content = (
                f"User rejected agent draft (approval {approval_id}) with note: {note or '(no note)'}.\n"
                f"Rejected draft: {original_text}"
            )
        else:
            content = (
                f"User rejected agent draft (approval {approval_id}).\n"
                f"Rejected draft: {original_text}"
            )

        meta: dict = {
            "approval_id": str(approval_id),
            "correction_kind": correction_kind,
            "original": original_text,
            "corrected": corrected_text,
            "source": "approval_queue",
        }
        if note:
            meta["note"] = note
        if run_id:
            meta["run_id"] = str(run_id)

        write = MemoryWrite(
            user_id=user_id,
            kind=MemoryKind.correction,
            content=content,
            meta=meta,
            source_run_id=run_id,
        )

        fragment_id = await store.write_long(write, pool=pool)

        logger.info(
            "correction.ingested",
            fragment_id=str(fragment_id),
            approval_id=str(approval_id),
            user_id=str(user_id),
            correction_kind=correction_kind,
        )

        _emit_langfuse_correction(fragment_id, approval_id, user_id, correction_kind)

        return fragment_id


def _tracer() -> otel_trace.Tracer:
    try:
        from rova_agent.observability.otel import get_tracer
        return get_tracer()
    except RuntimeError:
        return otel_trace.get_tracer("rova-agent.memory")


def _emit_langfuse_correction(
    fragment_id: UUID,
    approval_id: UUID,
    user_id: UUID,
    correction_kind: str,
) -> None:
    try:
        from rova_agent.observability.langfuse_client import get_langfuse
        lf = get_langfuse()
        lf.event(
            name="memory.correction_ingested",
            metadata={
                "fragment_id": str(fragment_id),
                "approval_id": str(approval_id),
                "user_id": str(user_id),
                "correction_kind": correction_kind,
            },
        )
    except Exception:
        pass
