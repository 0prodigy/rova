"""
rova_agent.tools.hitl.ask_user — B5 HITL ask_user tool.

Emits rova/run.question_pending via the inngest_client singleton (SDK, not raw httpx).
Returns {question_id, status: "pending"} — does NOT block.
The LangGraph node calling this should then interrupt(); that is the runtime's job.

Idempotency: ON CONFLICT (idempotency_key) DO NOTHING using a uuid4 generated per
invocation. For true cross-call idempotency, callers should pass the same
question text (the DB constraint is on idempotency_key which is per-call).

Args schema (AskUserArgs):
  question:  The question text shown to the user. ≤500 chars.
  run_id:    Agent run UUID.
  user_id:   User UUID.
  options:   Optional list of choice strings (presented as buttons in UI).
  urgency:   "low" | "normal" | "high". Stored in context jsonb.

Returns a dict::

    {"question_id": str, "status": "pending"}

On failure returns a dict::

    {"error": str}
"""

from __future__ import annotations

import json
import time
import uuid
from typing import Literal, Type

import structlog
from langchain_core.tools import BaseTool
from pydantic import BaseModel, Field, field_validator

logger = structlog.get_logger(__name__)

_MAX_QUESTION_CHARS = 500


class AskUserArgs(BaseModel):
    """Validated arguments for ask_user."""

    question: str = Field(..., description="Question text shown to the user. ≤500 chars.")
    run_id: str = Field(..., description="Agent run UUID.")
    user_id: str = Field(..., description="Rova user UUID.")
    options: list[str] | None = Field(
        default=None,
        description="Optional choice list (shown as buttons). ≤4 items.",
    )
    urgency: Literal["low", "normal", "high"] = Field(
        default="normal",
        description="Urgency hint: low|normal|high.",
    )

    @field_validator("question")
    @classmethod
    def question_length(cls, v: str) -> str:
        if not v or not v.strip():
            raise ValueError("question is required and must not be blank")
        if len(v) > _MAX_QUESTION_CHARS:
            raise ValueError(
                f"question exceeds {_MAX_QUESTION_CHARS} chars (got {len(v)}). "
                "Agent should be terse."
            )
        return v

    @field_validator("options")
    @classmethod
    def options_length(cls, v: list[str] | None) -> list[str] | None:
        if v is not None and len(v) > 4:
            raise ValueError(f"options list exceeds 4 items (got {len(v)})")
        return v


class AskUserTool(BaseTool):
    """
    Insert a question into agent_questions and emit rova/run.question_pending.

    Does NOT block. The runtime (LangGraph node) is responsible for calling
    interrupt() after this tool returns.
    """

    name: str = "ask_user"
    description: str = (
        "Present a question to the user and pause the run (HITL gate). "
        "Inserts an agent_questions row, emits rova/run.question_pending, "
        "returns {question_id, status: 'pending'}. Runtime calls interrupt()."
    )
    args_schema: Type[BaseModel] = AskUserArgs

    # Registry metadata (kept for DB sidecar / routes/tools.py)
    category: str = "hitl"
    sandbox_required: bool = False

    def _run(self, *args, **kwargs):
        raise NotImplementedError("AskUserTool is async-only; use ainvoke.")

    async def _arun(
        self,
        question: str,
        run_id: str,
        user_id: str,
        options: list[str] | None = None,
        urgency: Literal["low", "normal", "high"] = "normal",
        **kwargs,
    ) -> dict:
        # Reject hallucinated UUIDs from LLM-generated tool args.
        try:
            uuid.UUID(user_id); uuid.UUID(run_id)
        except (ValueError, TypeError, AttributeError):
            logger.warning("ask_user.invalid_ids",
                           user_id=str(user_id)[:50], run_id=str(run_id)[:50])
            return {"error": "ask_user requires valid UUID user_id and run_id "
                              "from agent state — LLM should not invent these"}

        t0 = time.monotonic()

        question_id = str(uuid.uuid4())
        action_id = str(uuid.uuid4())
        idempotency_key = f"ask_user:{action_id}"
        options_json = json.dumps(options or [])
        context_json = json.dumps({"urgency": urgency})

        from rova_agent.db import get_pool

        pool = await get_pool()
        inserted_id: str | None = None

        async with pool.acquire() as conn:
            async with conn.transaction():
                row = await conn.fetchrow(
                    """
                    INSERT INTO agent_questions
                        (id, user_id, run_id,
                         question_text, reasoning,
                         options, status,
                         idempotency_key, context,
                         expires_at, created_at)
                    VALUES
                        ($1::uuid, $2::uuid, $3::uuid,
                         $4, $5,
                         $6::jsonb, 'pending',
                         $7, $8::jsonb,
                         now() + INTERVAL '24 hours', now())
                    ON CONFLICT (idempotency_key) DO NOTHING
                    RETURNING id
                    """,
                    question_id,
                    user_id,
                    run_id,
                    question,
                    None,           # reasoning (not in B5 args schema)
                    options_json,
                    idempotency_key,
                    context_json,
                )
                if row is not None:
                    inserted_id = str(row["id"])
                else:
                    # Idempotent replay — fetch existing id
                    existing = await conn.fetchrow(
                        "SELECT id FROM agent_questions WHERE idempotency_key = $1",
                        idempotency_key,
                    )
                    if existing:
                        inserted_id = str(existing["id"])
                    else:
                        inserted_id = question_id  # fallback (unreachable in practice)

        # Emit Inngest event (best-effort; non-blocking)
        await _emit_question_pending(
            run_id=run_id,
            question_id=inserted_id,
            user_id=user_id,
        )

        logger.info(
            "ask_user.done",
            question_id=inserted_id,
            run_id=run_id,
            user_id=user_id,
            urgency=urgency,
        )

        return {"question_id": inserted_id, "status": "pending"}


async def _emit_question_pending(
    *, run_id: str, question_id: str, user_id: str
) -> None:
    """Emit rova/run.question_pending via the Inngest SDK client (best-effort)."""
    try:
        from rova_agent.inngest_client import get_client
        from rova_agent.events import make_question_pending_event

        client = get_client()
        event = make_question_pending_event(
            run_id=run_id,
            question_id=question_id,
            user_id=user_id,
        )
        await client.send(event)
        logger.info(
            "ask_user.inngest_emitted",
            event="rova/run.question_pending",
            question_id=question_id,
        )
    except Exception as exc:
        logger.warning(
            "ask_user.inngest_failed",
            error=str(exc),
            question_id=question_id,
        )
