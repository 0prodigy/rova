"""
rova_agent.tools.hitl.ask_user — B5 HITL ask_user tool (new registry-native version).

Distinct from the legacy rova_agent.tools.questions.ask_user:
  - Subclasses ToolBase (registry-aware) not the legacy no-op decorator pattern.
  - Emits rova/run.question_pending via the inngest_client singleton (SDK, not raw httpx).
  - Returns {question_id, status: "pending"} — does NOT block.
    The LangGraph node calling this should then interrupt(); that is the runtime's job.
  - Idempotency: ON CONFLICT (idempotency_key) DO NOTHING using action_id as key.

Args schema (AskUserArgs):
  question:  The question text shown to the user. ≤500 chars.
  run_id:    Agent run UUID.
  user_id:   User UUID.
  options:   Optional list of choice strings (presented as buttons in UI).
  urgency:   "low" | "normal" | "high". Stored in context jsonb.

Returns:
  {question_id: str, status: "pending"}
"""

from __future__ import annotations

import json
import time
import uuid
from typing import Any, ClassVar, Literal

import structlog
from pydantic import BaseModel, Field, field_validator

from rova_agent.tools.registry.base import ToolBase, ToolResult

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


class AskUserTool(ToolBase):
    """
    Insert a question into agent_questions and emit rova/run.question_pending.

    Does NOT block. The runtime (LangGraph node) is responsible for calling
    interrupt() after this tool returns.
    """

    name: ClassVar[str] = "ask_user"
    description: ClassVar[str] = (
        "Present a question to the user and pause the run (HITL gate). "
        "Inserts an agent_questions row, emits rova/run.question_pending, "
        "returns {question_id, status: 'pending'}. Runtime calls interrupt()."
    )
    args_schema: ClassVar[type[BaseModel]] = AskUserArgs
    category: ClassVar[str] = "hitl"
    safe_class: ClassVar[Literal["read", "write", "side_effect"]] = "side_effect"
    sandbox_required: ClassVar[bool] = False
    auth_keys: ClassVar[list[str]] = []

    async def invoke(
        self,
        args: BaseModel,
        *,
        run_id: str,
        user_id: str,
        action_id: str,
    ) -> ToolResult:
        t0 = time.monotonic()
        assert isinstance(args, AskUserArgs)

        question_id = str(uuid.uuid4())
        idempotency_key = f"ask_user:{action_id}"
        options_json = json.dumps(args.options or [])
        context_json = json.dumps({"urgency": args.urgency})

        # Override run_id/user_id from args (callers pass them via args_schema
        # so the agent can set them explicitly; the dispatcher also passes them
        # as kwargs which match).
        effective_run_id = args.run_id
        effective_user_id = args.user_id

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
                    effective_user_id,
                    effective_run_id,
                    args.question,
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
            run_id=effective_run_id,
            question_id=inserted_id,
            user_id=effective_user_id,
        )

        logger.info(
            "ask_user.done",
            question_id=inserted_id,
            run_id=effective_run_id,
            user_id=effective_user_id,
            urgency=args.urgency,
        )

        elapsed = int((time.monotonic() - t0) * 1000)
        return ToolResult(
            ok=True,
            value={"question_id": inserted_id, "status": "pending"},
            elapsed_ms=elapsed,
        )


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
