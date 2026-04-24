"""
Tool: ask_user — INBOUND clarification channel (Action Center).

Mirrors `queue_for_approval` structurally but serves a different purpose:

  - approval_queue: agent proposes OUTBOUND actions; user approves.
  - agent_questions: agent asks INBOUND clarifying questions mid-run.

Design (per T-W5-02 brief + advisor pass):
  - This tool only INSERTS the question row and emits rova/question.asked.
    It does NOT block — tools invoked by Agno cannot hold Inngest `step`
    handles. The workflow orchestrator in generic_goal.py observes the
    pending row at the next tick and transitions to a `wait_for_question`
    stage where `step.wait_for_event("rova/question.answered", match=...)`
    blocks until the Next.js API emits the answer.
  - On replay / duplicate call with same (run_id, tick, node_id), the
    UNIQUE idempotency_key constraint prevents a second insert; we fall
    through to a SELECT and return the existing row's state.
  - Guardrails: question_text ≤ 500 chars, options ≤ 4, ttl_hours ≤ 72.

Return shape on the initial ask:
  { question_id, status: 'pending', idempotency_key }

Return shape on an idempotent replay after the user answered:
  { question_id, status: 'answered'|'skipped'|'expired', answer_value, answer_note }

The calling workflow stage reads the answer back by SELECTing the row in
`wait_for_question_resume` (see generic_goal.py).
"""

from __future__ import annotations

import json as _json
import uuid
from typing import Any

import structlog

from rova_agent.tools.common import TOOL_HOOKS, assert_user_id

try:
    from agno.tools import tool  # type: ignore[import-untyped]
except ImportError:
    def tool(**_kw):  # type: ignore[misc]
        def _decorator(fn):
            return fn
        return _decorator

logger = structlog.get_logger(__name__)


# ── Guardrails ────────────────────────────────────────────────────────────

_MAX_QUESTION_CHARS = 500
_MAX_OPTIONS = 4
_MAX_TTL_HOURS = 72


def _validate_inputs(
    *,
    question_text: str,
    options: list[dict[str, str]] | None,
    ttl_hours: int,
) -> int:
    if not question_text or not question_text.strip():
        raise ValueError("ask_user: question_text is required")
    if len(question_text) > _MAX_QUESTION_CHARS:
        raise ValueError(
            f"ask_user: question_text exceeds {_MAX_QUESTION_CHARS} chars "
            f"(got {len(question_text)}). Agent should be terse."
        )
    if options is not None:
        if len(options) > _MAX_OPTIONS:
            raise ValueError(
                f"ask_user: options exceeds {_MAX_OPTIONS} "
                f"(got {len(options)})."
            )
        for opt in options:
            if "value" not in opt or "label" not in opt:
                raise ValueError(
                    "ask_user: each option must have {value, label} keys"
                )
    if ttl_hours <= 0:
        raise ValueError("ask_user: ttl_hours must be positive")
    # Cap
    return min(ttl_hours, _MAX_TTL_HOURS)


# ── Tool: ask_user ────────────────────────────────────────────────────────


@tool(
    name="ask_user",
    description=(
        "Pause the agent run and ask the user a clarifying question. "
        "Inserts an agent_questions row (status=pending), emits "
        "rova/question.asked, and returns the question_id. The workflow "
        "orchestrator will transition to wait_for_question on the next tick "
        "and resume when the user answers via the Action Center UI. "
        "Use sparingly — only when a choice genuinely blocks progress. "
        "question_text ≤ 500 chars. options ≤ 4. ttl_hours ≤ 72."
    ),
    requires_confirmation=False,
    cache_results=False,
    tool_hooks=TOOL_HOOKS,
)
async def ask_user(
    *,
    run_id: str,
    user_id: str,
    tick: int,
    node_id: str,
    question_text: str,
    reasoning: str | None = None,
    options: list[dict[str, str]] | None = None,
    ttl_hours: int = 24,
    context: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Ask the user a clarifying question. Returns the question_id and current
    status. The caller's workflow stage must subsequently wait for the
    rova/question.answered.<question_id> event to resume.

    Args:
        run_id:        Agent run UUID (for FK + audit).
        user_id:       Rova user id. Must match session user_id.
        tick:          Agent loop tick (component of idempotency_key).
        node_id:       Planner node that's asking (component of idempotency_key).
        question_text: The question to show the user. ≤ 500 chars.
        reasoning:     Why the agent is asking (shown in UI).
        options:       Optional [{value, label}]. Empty list = free-text answer.
        ttl_hours:     Hours until the question expires. Default 24, cap 72.
        context:       Arbitrary structured context (branch info, state snippet).

    Returns:
        Dict with shape:
          - Initial ask:   {question_id, idempotency_key, status: 'pending'}
          - Idempotent replay of answered question:
                {question_id, idempotency_key, status, answer_value, answer_note}
          - Guardrail violation raises ValueError.
    """
    assert_user_id("ask_user", user_id)

    ttl_hours = _validate_inputs(
        question_text=question_text,
        options=options,
        ttl_hours=ttl_hours,
    )

    idem_key = f"{run_id}:{tick}:{node_id}"
    options_json = _json.dumps(options or [])
    context_json = _json.dumps(context or {})

    from rova_agent.db import get_pool
    pool = await get_pool()

    question_id: str | None = None
    existing_status: str | None = None
    existing_answer_value: str | None = None
    existing_answer_note: str | None = None

    async with pool.acquire() as conn:
        async with conn.transaction():
            # Attempt insert; on conflict, SELECT the existing row.
            row = await conn.fetchrow(
                """
                INSERT INTO agent_questions
                    (id, user_id, run_id, question_text, reasoning,
                     options, status, idempotency_key, context,
                     expires_at, created_at)
                VALUES
                    ($1::uuid, $2::uuid, $3::uuid, $4, $5,
                     $6::jsonb, 'pending', $7, $8::jsonb,
                     now() + ($9 || ' hours')::interval, now())
                ON CONFLICT (idempotency_key) DO NOTHING
                RETURNING id, status, answer_value, answer_note
                """,
                str(uuid.uuid4()),
                user_id,
                run_id,
                question_text,
                reasoning,
                options_json,
                idem_key,
                context_json,
                str(ttl_hours),
            )

            if row is None:
                # Idempotent replay — fetch existing row's current state.
                existing = await conn.fetchrow(
                    """
                    SELECT id, status, answer_value, answer_note
                      FROM agent_questions
                     WHERE idempotency_key = $1
                    """,
                    idem_key,
                )
                if existing is None:
                    # Should be unreachable (ON CONFLICT means row exists).
                    raise RuntimeError(
                        f"ask_user: insert skipped but row not found for "
                        f"idempotency_key={idem_key!r}"
                    )
                question_id = str(existing["id"])
                existing_status = existing["status"]
                existing_answer_value = existing["answer_value"]
                existing_answer_note = existing["answer_note"]
            else:
                question_id = str(row["id"])

    # Emit rova/question.asked (best-effort; UI polls so not strictly required).
    if existing_status is None:
        await _emit_inngest_asked(
            user_id=user_id,
            run_id=run_id,
            question_id=question_id,
            question_text=question_text,
            options=options or [],
        )

    result: dict[str, Any] = {
        "question_id": question_id,
        "idempotency_key": idem_key,
        "status": existing_status or "pending",
    }
    if existing_status in ("answered", "skipped"):
        result["answer_value"] = existing_answer_value
        result["answer_note"] = existing_answer_note

    logger.info(
        "ask_user.done",
        question_id=question_id,
        run_id=run_id,
        user_id=user_id,
        status=result["status"],
        idem_key=idem_key,
    )
    return result


# ── Inngest emit ──────────────────────────────────────────────────────────


async def _emit_inngest_asked(
    *,
    user_id: str,
    run_id: str,
    question_id: str,
    question_text: str,
    options: list[dict[str, str]],
) -> None:
    """Emit rova/question.asked so subscribers (e.g. toast notifiers) can react.

    Best-effort — failure is logged but does not bubble up. The UI polls
    the Action Center endpoint for new questions as the primary signal.
    """
    try:
        from rova_agent.settings import get_settings
        settings = get_settings()
        if not settings.INNGEST_EVENT_KEY:
            logger.debug(
                "ask_user.inngest_skipped",
                reason="INNGEST_EVENT_KEY unset (dev mode)",
                question_id=question_id,
            )
            return
        import httpx
        base_url = "https://inn.gs/e"
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                f"{base_url}/{settings.INNGEST_EVENT_KEY}",
                json=[
                    {
                        "name": "rova/question.asked",
                        "data": {
                            "question_id": question_id,
                            "run_id": run_id,
                            "user_id": user_id,
                            "question_text": question_text,
                            "options": options,
                        },
                    }
                ],
            )
            resp.raise_for_status()
            logger.info(
                "ask_user.inngest_emitted",
                event="rova/question.asked",
                question_id=question_id,
            )
    except Exception as exc:
        logger.warning(
            "ask_user.inngest_failed",
            error=str(exc),
            question_id=question_id,
        )


# ── Helper: poll answer (used by workflow stage resume) ───────────────────


async def fetch_question_answer(question_id: str) -> dict[str, Any] | None:
    """
    SELECT the current answer for a question. Called by the workflow stage
    after `step.wait_for_event('rova/question.answered.<id>')` returns.

    Returns the answer dict or None if not answered yet (e.g. on timeout).
    """
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        row = await conn.fetchrow(
            """
            SELECT id, status, answer_value, answer_note, expires_at
              FROM agent_questions
             WHERE id = $1::uuid
            """,
            question_id,
        )
    if row is None:
        return None
    return {
        "question_id": str(row["id"]),
        "status": row["status"],
        "answer_value": row["answer_value"],
        "answer_note": row["answer_note"],
        "expires_at": row["expires_at"].isoformat() if row["expires_at"] else None,
    }


async def mark_question_expired(question_id: str) -> None:
    """
    Update a question to status='expired'. Called by the workflow stage
    when `wait_for_event` times out.
    """
    from rova_agent.db import get_pool

    pool = await get_pool()
    async with pool.acquire() as conn:
        await conn.execute(
            """
            UPDATE agent_questions
               SET status = 'expired'
             WHERE id = $1::uuid AND status = 'pending'
            """,
            question_id,
        )
    logger.info("ask_user.expired", question_id=question_id)
