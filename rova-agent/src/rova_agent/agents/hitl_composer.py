"""
HITL-Composer expert agent (C6).

Composes a CopyCard for a single plan node and persists it to approval_queue
with action_type='copy_paste_card'. Sets state.wait_reason='approval' so the
top graph interrupts for user confirmation.
"""
from __future__ import annotations

import json
import re
import uuid
from datetime import datetime, timezone
from pathlib import Path

import structlog

from rova_agent.agents.base import BaseExpertAgent
from rova_agent.agents.state import GoalState

logger = structlog.get_logger(__name__)

PROMPT_PATH = Path(__file__).resolve().parents[3] / "prompts" / "hitl_composer.v1.md"


def _load_prompt() -> str:
    text = PROMPT_PATH.read_text()
    if text.startswith("---"):
        parts = text.split("---", 2)
        if len(parts) >= 3:
            return parts[2].strip()
    return text.strip()


def _extract_json(text: str) -> dict:
    text = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, re.DOTALL)
    if fence:
        text = fence.group(1)
    return json.loads(text)


class CardSpecError(ValueError):
    pass


def _validate_card(card: dict) -> None:
    for k in ("title", "body", "instructions", "confirm_action"):
        if k not in card:
            raise CardSpecError(f"card missing {k!r}")
    if not (50 <= len(card["body"]) <= 4000):
        raise CardSpecError(f"body length {len(card['body'])} not in 50..4000")
    if len(card["instructions"]) > 500:
        raise CardSpecError("instructions > 500 chars")
    if card["confirm_action"] not in ("i_did_it", "skip", "reject"):
        raise CardSpecError(f"bad confirm_action {card['confirm_action']!r}")


class HITLComposer(BaseExpertAgent):
    name = "hitl_composer"
    role = "rova-exec"
    max_iters = 2

    def __init__(self, *, llm_chat_fn=None, persist_fn=None) -> None:
        if llm_chat_fn is None:
            from rova_agent.llm import llm_chat
            llm_chat_fn = llm_chat
        self._llm = llm_chat_fn
        self._persist = persist_fn or _persist_card

    async def run(self, state: GoalState) -> GoalState:
        cur_id = state.get("current_node_id")
        node = next((n for n in state.get("plan", []) if n["id"] == cur_id), None)
        intent = (node or {}).get("intent", state["goal_prompt"])

        # Pull most recent successful researcher/executor outcome as source content.
        source = ""
        for h in reversed(state.get("history", [])):
            if h.get("agent") in ("researcher", "executor") and (h.get("outcome") or {}).get("ok"):
                source = json.dumps(h["outcome"]["value"], default=str)[:4000]
                break

        system = _load_prompt()
        user = (
            f"goal_prompt: {state['goal_prompt']!r}\n"
            f"intent: {intent!r}\n"
            f"intake: {json.dumps(state.get('prereq_spec', {}).get('required_values', {}))[:1000]}\n"
            f"source_content: {source}\n"
            "Produce the card JSON."
        )

        last_err: str | None = None
        for attempt in range(self.max_iters):
            try:
                content = await self._llm(
                    run_id=state["run_id"], user_id=state["user_id"], role="rova-exec",
                    messages=[{"role": "system", "content": system},
                              {"role": "user", "content": user}],
                    max_tokens=2048, temperature=0.4,
                )
                card_spec = _extract_json(content)
                _validate_card(card_spec)
                card_id = str(uuid.uuid4())
                created_at = datetime.now(timezone.utc).isoformat()
                card = {
                    "card_id": card_id,
                    "title": card_spec["title"][:80],
                    "body": card_spec["body"],
                    "destination_url": card_spec.get("destination_url"),
                    "instructions": card_spec["instructions"],
                    "confirm_action": card_spec["confirm_action"],
                    "created_at": created_at,
                }

                # Persist (best-effort; errors fall through with logged warning)
                try:
                    await self._persist(card=card, run_id=state["run_id"], user_id=state["user_id"])
                except Exception as e:
                    logger.warning("hitl_composer.persist_failed", error=str(e))

                step = {
                    "step_id": f"hitl-{state.get('tick', 0)}",
                    "agent": "hitl_composer",
                    "thought": (f"Composed card: {card['title']}")[:200],
                    "tool_call": None,
                    "outcome": {
                        "action_id": card_id,
                        "ok": True,
                        "value": {"card_id": card_id, "title": card["title"]},
                        "error": None, "elapsed_ms": 0,
                    },
                    "kpi_delta": {"cards": 1.0},
                    "ts": created_at,
                }

                return {
                    **state,
                    "cards": list(state.get("cards", [])) + [card],
                    "history": state.get("history", []) + [step],
                    "status": "awaiting_human",
                    "wait_reason": "approval",
                    "wait_ref": card_id,
                    "tick": state.get("tick", 0) + 1,
                }
            except (json.JSONDecodeError, CardSpecError) as e:
                last_err = f"{type(e).__name__}: {e}"
                logger.warning("hitl_composer.retry", attempt=attempt + 1, error=last_err)

        return {
            **state,
            "status": "failed",
            "last_error": f"hitl_composer failed: {last_err}",
        }


async def _persist_card(*, card: dict, run_id: str, user_id: str) -> None:
    """Insert into approval_queue with action_type='copy_paste_card'."""
    from rova_agent.db import get_pool

    pool = await get_pool()
    idempotency_key = f"copy_paste_card:{card['card_id']}"
    async with pool.acquire() as conn:
        await conn.execute(
            """
            INSERT INTO approval_queue
              (id, user_id, run_id, action_type, status,
               draft_content, platform,
               card_title, destination_url_card, instructions_card,
               confirm_action_card, idempotency_key, action_payload,
               created_at)
            VALUES
              ($1::uuid, $2::uuid, $3::uuid, 'copy_paste_card', 'pending',
               $4, $5,
               $6, $7, $8,
               $9, $10, $11::jsonb,
               now())
            ON CONFLICT (idempotency_key) DO NOTHING
            """,
            card["card_id"], user_id, run_id,
            card["body"], "generic",
            card["title"], card.get("destination_url"), card["instructions"],
            card["confirm_action"], idempotency_key,
            json.dumps({"created_at": card["created_at"]}),
        )
